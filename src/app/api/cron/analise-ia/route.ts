import { NextResponse } from "next/server";
import Anthropic from "@anthropic-ai/sdk";
import { AI_REVIEW_MODEL, aiCreditOpinion, isReviewModel, type ReviewDocument } from "@/lib/ai/credit-review";
import { logger } from "@/lib/logger";
import { bearerMatches } from "@/lib/security/secret";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { readBoundedJson } from "@/lib/http/bounded-body";
import { extractPendingStatements } from "@/lib/ai/statement-extraction";
import { randomUUID } from "node:crypto";

const BATCH = 3;
const BUCKET = "application-documents";
// API limits: about 5 MB per image (base64) and 32 MB per request; the rest is listed as "not read".
const MAX_IMAGE_BYTES = 3_700_000;
const MAX_TOTAL_BYTES = 22_000_000;
const MAX_DOCUMENTS = 12;

type Admin = NonNullable<ReturnType<typeof createSupabaseAdminClient>>;

/** Downloads the active documents of an application and records each read in the audit log. */
async function loadDocuments(admin: Admin, applicationId: string, model: string) {
  const { data: rows } = await admin.from("application_documents")
    .select("id, store_id, document_type, mime_type, file_size_bytes, object_path")
    // The glasses prescription is health data, not a credit document: never sent to the AI.
    .eq("application_id", applicationId).eq("active", true).neq("document_type", "prescription").order("created_at", { ascending: true });
  const documents: ReviewDocument[] = [], skipped: string[] = [];
  let total = 0;
  for (const row of rows ?? []) {
    const size = Number(row.file_size_bytes);
    const tooBig = row.mime_type === "application/pdf" ? size > MAX_TOTAL_BYTES : size > MAX_IMAGE_BYTES;
    if (documents.length >= MAX_DOCUMENTS || tooBig || total + size > MAX_TOTAL_BYTES) { skipped.push(`${row.document_type} (arquivo grande demais)`); continue; }
    const { error: auditError } = await admin.from("audit_events").insert({
      store_id: row.store_id, application_id: applicationId, actor_id: null, event_type: "document.ai_review",
      details: { document_id: row.id, document_type: row.document_type, model },
    });
    if (auditError) throw new Error("Could not record document access audit");
    const { data: blob, error } = await admin.storage.from(BUCKET).download(row.object_path);
    if (error || !blob) { skipped.push(`${row.document_type} (arquivo indisponível)`); continue; }
    documents.push({ type: row.document_type, mime: row.mime_type, data: Buffer.from(await blob.arrayBuffer()) });
    total += size;
  }
  return { documents, skipped };
}

/**
 * Authenticated cron worker (every minute, only when ANTHROPIC_API_KEY is set). Writes the AI opinion for new
 * submitted applications, then asks the database to approve the easy cases; the database checks every rule again
 * and the switch an admin controls. The AI never rejects: those stay in the queue for a person.
 */
export async function POST(request: Request) {
  if (!bearerMatches(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const admin = createSupabaseAdminClient();
  if (!admin || !(process.env.ANTHROPIC_API_KEY || process.env.OPENAI_API_KEY)) return NextResponse.json({ error: "not_configured" }, { status: 503 });
  // Optional model override to compare providers on test data (same cron secret; plain model ids only).
  const body = await readBoundedJson<{ model?: unknown } | null>(request, 2_048).catch(() => null);
  const model = typeof body?.model === "string" && isReviewModel(body.model) ? body.model : AI_REVIEW_MODEL;

  // Statement lines for the payment capacity (transcription only; the numbers come from code). Failures never stop the opinions.
  const statements = await extractPendingStatements(admin).catch(() => ({ read: 0, failed: 1 }));

  const { data: pending, error } = await admin.rpc("ai_review_queue", { p_limit: 50 });
  if (error) return NextResponse.json({ error: "query_failed" }, { status: 500 });

  let reviewed = 0, approved = 0, failed = 0;
  const usage: { application: string; model: string; input_tokens: number; output_tokens: number; ms: number }[] = [];
  const workerId = `analise-ia:${randomUUID()}`;
  let claimedCount = 0;
  for (const row of pending ?? []) {
    if (claimedCount >= BATCH) break;
    const { data: claimed, error: claimError } = await admin.rpc("claim_ai_review", { p_application_id: row.id, p_worker_id: workerId });
    if (claimError) { failed++; continue; }
    if (claimed !== true) continue;
    claimedCount++;
    let releaseClaim = false;
    try {
      const [{ data: input }, { data: identity }] = await Promise.all([
        admin.rpc("ai_review_input", { p_application_id: row.id }),
        admin.rpc("ai_review_identity", { p_application_id: row.id }),
      ]);
      if (!input) { releaseClaim = true; continue; }
      const { documents, skipped } = await loadDocuments(admin, row.id, model);
      // No usable answer (refusal, cut off, invalid JSON): recorded once so it is not paid for again every minute.
      const started = Date.now();
      const ai = await aiCreditOpinion(input, identity, documents, skipped, model);
      usage.push({ application: row.id, model: ai.model, input_tokens: ai.inputTokens, output_tokens: ai.outputTokens, ms: Date.now() - started });
      const opinion = ai.opinion ?? { recommendation: "unavailable" as const, summary: "A IA não conseguiu dar um parecer para esta ficha.", points: [], documents_ok: false, document_findings: [] };
      const { error: insertError } = await admin.from("application_ai_reviews").insert({
        application_id: row.id, store_id: row.store_id, recommendation: opinion.recommendation,
        summary: opinion.summary, points: opinion.points, model: ai.model,
        documents_ok: opinion.documents_ok, document_findings: opinion.document_findings,
      });
      if (insertError) { failed++; continue; }
      reviewed++;
      releaseClaim = true;
      if (opinion.recommendation !== "approve") continue;
      const { data: result } = await admin.rpc("auto_approve_application", { p_application_id: row.id });
      if (result === "approved") approved++;
    } catch (caught) {
      failed++;
      logger.warn({ application: row.id, status: caught instanceof Anthropic.APIError ? caught.status : undefined }, "ai review failed");
    } finally {
      if (releaseClaim) await admin.rpc("release_ai_review_claim", { p_application_id: row.id, p_worker_id: workerId });
    }
  }
  await admin.rpc("record_heartbeat", { p_job: "analise_ia", p_ok: failed === 0, p_error: failed ? "falhas_no_parecer" : null, p_details: { reviewed, approved, failed, statements } });
  return NextResponse.json({ ok: true, reviewed, approved, failed, statements, usage });
}
