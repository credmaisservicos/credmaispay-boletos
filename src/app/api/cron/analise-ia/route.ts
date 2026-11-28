import { NextResponse } from "next/server";
import Anthropic from "@anthropic-ai/sdk";
import { AI_REVIEW_MODEL, aiCreditOpinion, aiReviewConfigured, type ReviewDocument } from "@/lib/ai/credit-review";
import { logger } from "@/lib/logger";
import { bearerMatches } from "@/lib/security/secret";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { extractPendingStatements } from "@/lib/ai/statement-extraction";
import { randomUUID } from "node:crypto";
import { storedBytesProblem } from "@/lib/attachment-file.mjs";
import { heartbeatWriteError } from "@/lib/health";

const BATCH = 3;
const QUEUE_SAMPLE_LIMIT = 50;
const BUCKET = "application-documents";
// API limits: about 5 MB per image (base64) and 32 MB per request; the rest is listed as "not read".
const MAX_IMAGE_BYTES = 3_700_000;
const MAX_TOTAL_BYTES = 22_000_000;
const MAX_DOCUMENTS = 12;

type Admin = NonNullable<ReturnType<typeof createSupabaseAdminClient>>;
class ReviewContextLoadError extends Error {}

/** Downloads the active documents of an application and records each read in the audit log. */
async function loadDocuments(admin: Admin, applicationId: string, model: string) {
  const { data: rows, error: rowsError } = await admin.from("application_documents")
    .select("id, store_id, document_type, mime_type, file_size_bytes, object_path, statement_month, additional_statement_months")
    .eq("application_id", applicationId).eq("active", true).neq("document_type", "prescription").order("created_at", { ascending: true });
  if (rowsError) throw new ReviewContextLoadError("Could not load document list");
  const documents: ReviewDocument[] = [], skipped: string[] = [];
  const evidence = { identity: 0, address: 0, statementMonths: new Set<string>(), income: 0 };
  let total = 0;
  for (const row of rows ?? []) {
    const size = Number(row.file_size_bytes);
    const tooBig = row.mime_type === "application/pdf" ? size > MAX_TOTAL_BYTES : size > MAX_IMAGE_BYTES;
    if (documents.length >= MAX_DOCUMENTS || tooBig || total + size > MAX_TOTAL_BYTES) { skipped.push(`${row.document_type} (arquivo grande demais)`); continue; }
    const { error: auditError } = await admin.from("audit_events").insert({
      store_id: row.store_id, application_id: applicationId, actor_id: null, event_type: "document.ai_review",
      details: { document_id: row.id, document_type: row.document_type, model },
    });
    if (auditError) throw new ReviewContextLoadError("Could not record document access audit");
    let blob: Blob | null = null, error: unknown = null;
    try {
      const downloaded = await admin.storage.from(BUCKET).download(row.object_path);
      blob = downloaded.data;
      error = downloaded.error;
    } catch (caught) { error = caught; }
    if (error || !blob) { skipped.push(`${row.document_type} (arquivo indisponível)`); continue; }
    let data: Buffer;
    try { data = Buffer.from(await blob.arrayBuffer()); }
    catch { skipped.push("falha na leitura do arquivo"); continue; }
    const realProblem = storedBytesProblem(data, row.mime_type, Math.min(row.mime_type === "application/pdf" ? MAX_TOTAL_BYTES : MAX_IMAGE_BYTES, MAX_TOTAL_BYTES - total));
    if (realProblem) { skipped.push(`${row.document_type} (${realProblem === "tipo" ? "formato não confere" : "arquivo grande demais"})`); continue; }
    const statementMonths = row.document_type === "bank_statement" && row.statement_month
      ? [row.statement_month, ...(row.additional_statement_months ?? [])] : undefined;
    documents.push({ type: row.document_type, mime: row.mime_type, data, statementMonths });
    if (row.document_type === "identity") evidence.identity++;
    if (row.document_type === "address") evidence.address++;
    for (const month of statementMonths ?? []) evidence.statementMonths.add(month);
    if (row.document_type === "payslip" || row.document_type === "other_income") evidence.income++;
    total += data.length;
  }
  return {
    documents, skipped,
    requiredEvidenceComplete: skipped.length === 0 && evidence.identity === 1 && evidence.address === 1
      && evidence.statementMonths.size === 3 && evidence.income > 0,
  };
}

/**
 * Authenticated cron worker (every minute). Local statement OCR runs on its own; configured AI writes opinions for new
 * submitted applications and may ask the database to approve easy cases. The database checks every rule again and
 * the switch an admin controls. The AI never rejects: those stay in the queue for a person.
 */
export async function POST(request: Request) {
  if (!bearerMatches(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const runStartedAt = performance.now();
  const admin = createSupabaseAdminClient();
  if (!admin) return NextResponse.json({ error: "not_configured" }, { status: 503 });

  const runStarted = performance.now();
  // Local OCR runs independently of the optional paid AI provider; unreadable statements never stop the opinions.
  const statements = await extractPendingStatements(admin).catch(() => ({ read: 0, failed: 1, sampled: null, claimed: 0, sampleLimit: null }));
  const opinionsStarted = performance.now();
  const report = async (problem: string | null, sampled: number | null, claimed = 0, review = { reviewed: 0, approved: 0, failed: statements.failed }) => {
    const finished = performance.now();
    const persistenceError = await heartbeatWriteError(() => admin.rpc("record_heartbeat", {
      p_job: "analise_ia", p_ok: problem === null, p_error: problem, p_details: {
        duration_ms: Math.floor(finished - runStartedAt),
        ...review,
        duracao_ms: Math.floor(finished - runStarted),
        extratos_ms: Math.floor(opinionsStarted - runStarted),
        parecer_ms: Math.floor(finished - opinionsStarted),
        extratos_amostrados: statements.sampled,
        extratos_limite_amostra: statements.sampleLimit,
        extratos_reservados: statements.claimed,
        extratos_lidos: statements.read,
        extratos_falhas: statements.failed,
        parecer_amostrados: sampled,
        parecer_limite_amostra: QUEUE_SAMPLE_LIMIT,
        parecer_reservados: claimed,
      },
    }));
    if (persistenceError) logger.warn({ code: persistenceError }, "AI review heartbeat could not be saved");
    return !persistenceError;
  };
  if (!aiReviewConfigured()) {
    const saved = await report("not_configured", null);
    const error = saved ? "not_configured" : "heartbeat_persistence_failed";
    return NextResponse.json({ error, statements }, { status: 503 });
  }

  const queue = await Promise.resolve(admin.rpc("ai_review_queue", { p_limit: QUEUE_SAMPLE_LIMIT })).catch(() => null);
  if (!queue || queue.error || !Array.isArray(queue.data)) {
    const saved = await report("query_failed", null);
    if (saved) return NextResponse.json({ error: "query_failed" }, { status: 500 });
    return NextResponse.json({ error: "heartbeat_persistence_failed", statements }, { status: 503 });
  }
  const pending = queue.data;

  let reviewed = 0, approved = 0, failed = 0;
  const usage: { application: string; model: string; input_tokens: number; output_tokens: number; ms: number }[] = [];
  const workerId = `analise-ia:${randomUUID()}`;
  let claimedCount = 0;
  for (const row of pending) {
    if (claimedCount >= BATCH) break;
    const { data: claimed, error: claimError } = await admin.rpc("claim_ai_review", { p_application_id: row.id, p_worker_id: workerId });
    if (claimError) { failed++; continue; }
    if (claimed !== true) continue;
    claimedCount++;
    let releaseClaim = false;
    try {
      const [{ data: input, error: inputError }, { data: identity, error: identityError }] = await Promise.all([
        admin.rpc("ai_review_input", { p_application_id: row.id }),
        admin.rpc("ai_review_identity", { p_application_id: row.id }),
      ]);
      if (inputError || identityError) throw new ReviewContextLoadError("Could not load application review context");
      if (!input || !identity) { releaseClaim = true; continue; }
      const { documents, skipped, requiredEvidenceComplete } = await loadDocuments(admin, row.id, AI_REVIEW_MODEL);
      // No usable answer (refusal, cut off, invalid JSON): recorded once so it is not paid for again every minute.
      const started = Date.now();
      const ai = await aiCreditOpinion(input, identity, documents, skipped);
      usage.push({ application: row.id, model: ai.model, input_tokens: ai.inputTokens, output_tokens: ai.outputTokens, ms: Date.now() - started });
      const opinion = ai.opinion ?? { recommendation: "unavailable" as const, summary: "A IA não conseguiu dar um parecer para esta ficha.", points: [], documents_ok: false, document_findings: [] };
      const documentsOk = requiredEvidenceComplete && opinion.documents_ok;
      const incompleteEvidenceFinding = !requiredEvidenceComplete
        ? skipped.length ? "Nem todos os documentos ativos puderam ser lidos." : "A documentação obrigatória da ficha está incompleta."
        : null;
      const recommendation = opinion.recommendation === "approve" && !documentsOk ? "request_info" : opinion.recommendation;
      const { error: insertError } = await admin.from("application_ai_reviews").insert({
        application_id: row.id, store_id: row.store_id, recommendation,
        summary: recommendation === "request_info" && opinion.recommendation === "approve"
          ? "A aprovação automática foi adiada porque não foi possível confirmar os documentos obrigatórios."
          : opinion.summary,
        points: opinion.points, model: ai.model,
        documents_ok: documentsOk, documents_read_complete: requiredEvidenceComplete,
        document_findings: [...opinion.document_findings, ...(incompleteEvidenceFinding ? [incompleteEvidenceFinding] : [])].slice(0, 10),
      });
      if (insertError) { failed++; continue; }
      reviewed++;
      releaseClaim = true;
      if (recommendation !== "approve") continue;
      const { data: result, error: approvalError } = await admin.rpc("auto_approve_application", { p_application_id: row.id });
      if (approvalError) {
        failed++;
        logger.warn({ application: row.id, code: approvalError.code }, "automatic approval failed");
        continue;
      }
      if (result === "approved") approved++;
    } catch (caught) {
      failed++;
      if (caught instanceof ReviewContextLoadError) releaseClaim = true;
      logger.warn({ application: row.id, status: caught instanceof Anthropic.APIError ? caught.status : undefined }, "ai review failed");
    } finally {
      if (releaseClaim) await admin.rpc("release_ai_review_claim", { p_application_id: row.id, p_worker_id: workerId });
    }
  }
  const totalFailed = failed + statements.failed;
  const results = { reviewed, approved, failed: totalFailed, statements, usage };
  const saved = await report(totalFailed ? "falhas_na_analise_ou_extracao" : null, pending.length, claimedCount, { reviewed, approved, failed: totalFailed });
  if (!saved) return NextResponse.json({ ok: false, ...results, error: "heartbeat_persistence_failed" }, { status: 503 });
  return NextResponse.json({ ok: totalFailed === 0, ...results }, { status: totalFailed ? 503 : 200 });
}
