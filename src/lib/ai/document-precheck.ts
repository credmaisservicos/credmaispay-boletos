import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { aiDocumentPrecheck, AI_REVIEW_MODEL, aiReviewConfigured } from "@/lib/ai/credit-review";
import { logger } from "@/lib/logger";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { storedBytesProblem } from "@/lib/attachment-file.mjs";

export type PrecheckOutcome = "ok" | "attention" | "unavailable" | "done" | "busy" | "rate_limited" | "not_allowed" | "not_configured";

const BUCKET = "application-documents";
// Same API limits as the opinion worker: about 5 MB per image (base64) and 32 MB per request.
const MAX_IMAGE_BYTES = 3_700_000;
const MAX_PDF_BYTES = 22_000_000;

/**
 * AI pre-check of one document at the counter (advisory only, never blocks the submission). The document is
 * read with the store user's session (RLS proves access) and the database reserves the check (store, status
 * and per-store limits). Only then the server downloads the file and the form identity with the admin key,
 * records the read in audit_events (document.ai_review) and stores the result.
 */
export async function runDocumentPrecheck(client: SupabaseClient, documentId: string): Promise<PrecheckOutcome> {
  const admin = createSupabaseAdminClient();
  if (!admin || !aiReviewConfigured()) return "not_configured";
  const { data: document } = await client.from("application_documents")
    .select("id, store_id, application_id, document_type, mime_type, file_size_bytes, object_path, statement_month, additional_statement_months")
    .eq("id", documentId).eq("active", true).maybeSingle();
  // Legacy optical prescriptions are health data and remain excluded from credit analysis.
  if (!document || document.document_type === "prescription") return "not_allowed";
  const { data: claim, error } = await client.rpc("claim_document_precheck", { p_document_id: documentId });
  if (error || typeof claim !== "string") return "not_allowed";
  if (claim !== "claimed") return claim as PrecheckOutcome;

  const finish = async (values: Record<string, unknown>) => {
    await admin.from("document_ai_prechecks").update({ ...values, finished_at: new Date().toISOString() }).eq("document_id", documentId);
  };
  const size = Number(document.file_size_bytes);
  if (size > (document.mime_type === "application/pdf" ? MAX_PDF_BYTES : MAX_IMAGE_BYTES)) {
    await finish({ status: "unavailable", summary: "Arquivo grande demais para a pré-checagem. A análise confere normalmente." });
    return "unavailable";
  }
  const { error: auditError } = await admin.from("audit_events").insert({
    store_id: document.store_id, application_id: document.application_id, actor_id: null, event_type: "document.ai_review",
    details: { document_id: document.id, document_type: document.document_type, model: AI_REVIEW_MODEL, purpose: "precheck" },
  });
  if (auditError) {
    await finish({ status: "unavailable", summary: "Não foi possível registrar a leitura do documento." });
    return "unavailable";
  }
  const [{ data: blob }, { data: identity }] = await Promise.all([
    admin.storage.from(BUCKET).download(document.object_path),
    admin.rpc("ai_review_identity", { p_application_id: document.application_id }),
  ]);
  if (!blob || !identity) {
    await finish({ status: "unavailable", summary: "Não foi possível ler o arquivo agora." });
    return "unavailable";
  }
  try {
    const data = Buffer.from(await blob.arrayBuffer());
    const realProblem = storedBytesProblem(data, document.mime_type, document.mime_type === "application/pdf" ? MAX_PDF_BYTES : MAX_IMAGE_BYTES);
    if (realProblem) {
      await finish({ status: "unavailable", summary: realProblem === "tipo" ? "O formato do arquivo não confere com o envio. A análise confere normalmente." : "Arquivo grande demais para a pré-checagem. A análise confere normalmente." });
      return "unavailable";
    }
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
    const statementMonths = document.statement_month ? [document.statement_month, ...(document.additional_statement_months ?? [])] : undefined;
    const result = await aiDocumentPrecheck({ type: document.document_type, mime: document.mime_type, data, statementMonths }, identity, today);
    if (!result.value) {
      await finish({ status: "unavailable", model: result.model, summary: "A IA não conseguiu conferir este documento." });
      return "unavailable";
    }
    const status = result.value.legible && result.value.matches_form ? "ok" : "attention";
    await finish({ status, model: result.model, legible: result.value.legible, matches_form: result.value.matches_form, summary: result.value.summary, findings: result.value.findings });
    logger.info({ document: documentId, model: result.model, input_tokens: result.inputTokens, output_tokens: result.outputTokens }, "document precheck");
    return status;
  } catch {
    logger.warn({ document: documentId }, "document precheck failed");
    await finish({ status: "unavailable", summary: "Pré-checagem indisponível no momento." });
    return "unavailable";
  }
}
