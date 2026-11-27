import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { aiStatementExtraction, aiStatementFromText, AI_REVIEW_MODEL, isOpenAi } from "@/lib/ai/credit-review";
import { createHash } from "node:crypto";
import { nativePdfPages } from "@/lib/ai/pdf-text";
import { ocrUsable, visionConfigured, visionOcr } from "@/lib/vision/client";
import { refreshCapacitySnapshot } from "@/lib/capacity/load";
import { logger } from "@/lib/logger";
import { storedBytesProblem } from "@/lib/attachment-file.mjs";

const BUCKET = "application-documents";
const MAX_IMAGE_BYTES = 3_700_000;
const MAX_PDF_BYTES = 22_000_000;
const QUEUE_SAMPLE_LIMIT = 40;

/**
 * Reads the bank statements of submitted applications into structured lines (one document per claim, at most three
 * attempts). The AI only transcribes: classification, recurrence and the 30% cap are computed by code. Admin client.
 */
export async function extractPendingStatements(admin: SupabaseClient, maxDocuments = 3) {
  const { data: documents, error: queueError } = await admin.rpc("statement_extraction_queue", { p_limit: QUEUE_SAMPLE_LIMIT });
  if (queueError) return { read: 0, failed: 1, sampled: null, claimed: 0, sampleLimit: QUEUE_SAMPLE_LIMIT };
  let read = 0, failed = 0;
  const touched = new Set<string>();
  let claimedCount = 0;
  for (const doc of documents ?? []) {
    if (claimedCount >= maxDocuments) break;
    const { data: claimed, error: claimError } = await admin.rpc("claim_statement_extraction", { p_document_id: doc.id });
    if (claimError) { failed++; continue; }
    if (claimed !== true) continue;
    claimedCount++;
    touched.add(doc.application_id);
    const finish = (values: Record<string, unknown>) => admin.from("application_statement_runs").update({ ...values, finished_at: new Date().toISOString() }).eq("document_id", doc.id);
    try {
      if (Number(doc.file_size_bytes) > (doc.mime_type === "application/pdf" ? MAX_PDF_BYTES : MAX_IMAGE_BYTES)) {
        await finish({ status: "unavailable", summary: "Arquivo grande demais para a leitura automática." });
        continue;
      }
      const { error: auditError } = await admin.from("audit_events").insert({
        store_id: doc.store_id, application_id: doc.application_id, actor_id: null, event_type: "document.ai_review",
        details: { document_id: doc.id, document_type: "bank_statement", model: AI_REVIEW_MODEL, purpose: "statement_extraction" },
      });
      if (auditError) { await finish({ status: "failed", summary: "Não foi possível registrar a leitura do documento." }); failed++; continue; }
      const { data: blob } = await admin.storage.from(BUCKET).download(doc.object_path);
      if (!blob) { await finish({ status: "failed", summary: "Arquivo indisponível." }); failed++; continue; }
      const bytes = Buffer.from(await blob.arrayBuffer());
      const realProblem = storedBytesProblem(bytes, doc.mime_type, doc.mime_type === "application/pdf" ? MAX_PDF_BYTES : MAX_IMAGE_BYTES);
      if (realProblem) {
        await finish({ status: "unavailable", summary: realProblem === "tipo" ? "O formato do arquivo não confere com o envio." : "Arquivo grande demais para a leitura automática." });
        continue;
      }
      // OpenAI reads scanned statements directly. Native PDF text still avoids an image request.
      let texts = doc.mime_type === "application/pdf" ? await nativePdfPages(bytes) : null;
      let source: "pdf_text" | "ocr" | "vision" = texts ? "pdf_text" : "vision";
      let evidence = (texts ?? []).map((text, index) => ({ page: index + 1, text, confidence: null as number | null }));
      let ocrError: string | null = null, ocrTruncated = false;
      if (!texts && !isOpenAi(AI_REVIEW_MODEL)) {
        if (!visionConfigured()) ocrError = "nao_configurado";
        else {
          const ocr = await visionOcr(bytes);
          if (!ocr.ok) ocrError = ocr.reason;
          else if (!ocrUsable(ocr.value)) ocrError = ocr.value.timed_out ? "tempo_esgotado" : "ilegivel";
          else { texts = ocr.value.pages.map((page) => page.text); source = "ocr"; ocrTruncated = ocr.value.truncated; evidence = ocr.value.pages.map((page) => ({ page: page.page, text: page.text, confidence: page.confidence })); }
        }
      }
      if (evidence.length) {
        const engine = source === "ocr" ? "rapidocr-onnxruntime/pp-ocrv4" : "unpdf";
        await admin.from("application_document_pages").delete().eq("document_id", doc.id);
        await admin.from("application_document_pages").insert(evidence.map((item) => ({
          document_id: doc.id, application_id: doc.application_id, store_id: doc.store_id, page: item.page, source, engine, chars: item.text.length,
          confidence_bp: item.confidence === null ? null : Math.round(item.confidence * 10000), text_sha256: createHash("sha256").update(item.text).digest("hex"),
        })));
      }
      const months = doc.statement_month ? [doc.statement_month, ...(doc.additional_statement_months ?? [])] : [];
      const result = texts ? await aiStatementFromText(texts, months) : await aiStatementExtraction({ type: "bank_statement", mime: doc.mime_type, data: bytes }, months);
      const usage = { model: result.model, input_tokens: result.inputTokens, output_tokens: result.outputTokens, source, ocr_error: ocrError };
      const declaredMonths = new Set(months.map((month) => month.slice(0, 7)));
      const lines = result.value?.lines.filter((line) => declaredMonths.has(line.date.slice(0, 7))) ?? [];
      if (!result.value?.legible || !lines.length) {
        await finish({ ...usage, status: "unavailable", summary: result.value && !result.value.legible ? "Extrato ilegível ou incompleto." : "A IA não conseguiu transcrever este extrato." });
        continue;
      }
      await admin.from("application_statement_lines").delete().eq("document_id", doc.id);
      const rows = lines.map((line) => ({
        document_id: doc.id, application_id: doc.application_id, store_id: doc.store_id, page: line.page, occurred_on: line.date,
        amount_cents: line.amount_cents, direction: line.direction, counterparty: line.counterparty, description: line.description,
      }));
      const { error: insertError } = await admin.from("application_statement_lines").insert(rows);
      if (insertError) { await finish({ ...usage, status: "failed", summary: "Não foi possível guardar os lançamentos." }); failed++; continue; }
      await finish({ ...usage, status: "done", line_count: rows.length, truncated: result.value.truncated || ocrTruncated, summary: null });
      read++;
    } catch {
      logger.warn({ document: doc.id }, "statement extraction failed");
      await finish({ status: "failed", summary: "Leitura indisponível no momento." });
      failed++;
    }
  }
  for (const id of touched) await refreshCapacitySnapshot(admin, id);
  return { read, failed, sampled: documents?.length ?? 0, claimed: claimedCount, sampleLimit: QUEUE_SAMPLE_LIMIT };
}
