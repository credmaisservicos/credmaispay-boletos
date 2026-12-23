import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadTs } from "./_ts-module.mjs";
import * as attachmentFile from "../src/lib/attachment-file.mjs";
import { readSource } from "./_source.mjs";

const health = loadTs("src/lib/health.ts", { "server-only": {} });
const MAGIC = { "image/jpeg": [0xff, 0xd8, 0xff, 0xe0], "image/png": [0x89, 0x50, 0x4e, 0x47], "application/pdf": [0x25, 0x50, 0x44, 0x46] };

const completeDocuments = [
  { id: "identity", store_id: "store-1", document_type: "identity", mime_type: "image/jpeg", file_size_bytes: 1, object_path: "identity" },
  { id: "address", store_id: "store-1", document_type: "address", mime_type: "application/pdf", file_size_bytes: 1, object_path: "address" },
  ...["2026-07-01", "2026-08-01", "2026-09-01"].map((statement_month, index) => ({ id: `statement-${index}`, store_id: "store-1", document_type: "bank_statement", statement_month, mime_type: "application/pdf", file_size_bytes: 1, object_path: `statement-${index}` })),
  { id: "income", store_id: "store-1", document_type: "payslip", mime_type: "application/pdf", file_size_bytes: 1, object_path: "income" },
];

function setup({ statements = { read: 0, failed: 0, sampled: 0, claimed: 0, sampleLimit: 40 }, approvalError = true, documents = completeDocuments, unreadPaths = [], aiConfigured = true, storedBytes = {}, pending = [{ id: "app-1", store_id: "store-1" }], queueError = null, heartbeatError = null } = {}) {
  const calls = [];
  const admin = {
    from(table) {
      const query = {
        select() { return query; }, eq() { return query; }, neq() { return query; }, order() { return query; },
        insert(value) { calls.push({ table, insert: value }); return Promise.resolve({ error: null }); },
        then(resolve, reject) { return Promise.resolve({ data: table === "application_documents" ? documents : [], error: null }).then(resolve, reject); },
      };
      calls.push({ table });
      return query;
    },
    storage: { from: () => ({ download: async path => unreadPaths.includes(path)
      ? { data: null, error: { message: "unavailable" } }
      : { data: new Blob([new Uint8Array(storedBytes[path] ?? MAGIC[documents.find(row => row.object_path === path).mime_type])]), error: null } }) },
    async rpc(name, args) {
      calls.push({ name, args });
      if (name === "ai_review_queue") return { data: pending, error: queueError };
      if (name === "record_heartbeat") return { error: heartbeatError };
      if (name === "claim_ai_review") return { data: true, error: null };
      if (name === "ai_review_input" || name === "ai_review_identity") return { data: { eligible: true }, error: null };
      if (name === "auto_approve_application") return { data: approvalError ? null : "approved", error: approvalError ? { code: "XX000" } : null };
      return { data: null, error: null };
    },
  };
  class Anthropic { static APIError = class extends Error {}; }
  const route = loadTs("src/app/api/cron/analise-ia/route.ts", {
    "next/server": { NextResponse: { json: Response.json } },
    "@anthropic-ai/sdk": Anthropic,
    "@/lib/ai/credit-review": {
      AI_REVIEW_MODEL: "approved-model",
      aiReviewConfigured: () => aiConfigured,
      aiCreditOpinion: async () => ({ model: "approved-model", inputTokens: 1, outputTokens: 1, opinion: {
        recommendation: "approve", summary: "Parecer de teste", points: [], documents_ok: true, document_findings: [],
      } }),
    },
    "@/lib/logger": { logger: { warn() {} } },
    "@/lib/health": health,
    "@/lib/attachment-file.mjs": attachmentFile,
    "@/lib/security/secret": { bearerMatches: header => header === "Bearer test-secret" },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => admin },
    "@/lib/ai/statement-extraction": { extractPendingStatements: async () => { calls.push({ name: "extractPendingStatements" }); return statements; } },
    fetch: globalThis.fetch,
  }, { CRON_SECRET: "test-secret" });
  return { calls, post: () => route.POST(new Request("https://app.test/api/cron/analise-ia", { method: "POST", headers: { authorization: "Bearer test-secret" } })) };
}

test("automatic-approval RPC errors make the AI cron report failure", async () => {
  const s = setup();
  const response = await s.post();
  const body = await response.json();
  assert.equal(response.status, 503);
  assert.deepEqual({ ok: body.ok, failed: body.failed }, { ok: false, failed: 1 });
  assert.equal(s.calls.find(call => call.name === "record_heartbeat").args.p_ok, false);
});

test("statement extraction failures make the AI cron unhealthy even when opinions succeed", async () => {
  const s = setup({ statements: { read: 0, failed: 1 }, approvalError: false });
  const response = await s.post();
  const body = await response.json();
  assert.equal(response.status, 503);
  assert.equal(body.ok, false);
  assert.equal(body.failed, 1);
  assert.equal(s.calls.find(call => call.name === "record_heartbeat").args.p_ok, false);
});

test("local statement OCR runs when the paid AI opinion provider is not configured", async () => {
  const s = setup({ aiConfigured: false, statements: { read: 2, failed: 0 } });
  const response = await s.post();
  const body = await response.json();
  assert.equal(response.status, 503);
  assert.equal(body.error, "not_configured");
  assert.deepEqual(body.statements, { read: 2, failed: 0 });
  assert.equal(s.calls.some(call => call.name === "extractPendingStatements"), true);
  assert.equal(s.calls.some(call => call.name === "ai_review_queue"), false);
  const heartbeat = s.calls.find(call => call.name === "record_heartbeat").args;
  assert.equal(heartbeat.p_ok, false);
  assert.equal(heartbeat.p_error, "not_configured");
  assert.equal(heartbeat.p_details.extratos_lidos, 2);
  assert.equal(heartbeat.p_details.parecer_amostrados, null);
});

test("an inaccessible opinion queue records the error and keeps the statement counters", async () => {
  for (const unavailable of [{ queueError: { code: "08006" } }, { pending: null }]) {
    const s = setup({ ...unavailable, statements: { read: 2, failed: 0, sampled: 3, claimed: 2, sampleLimit: 40 } });
    const reply = await s.post();
    assert.equal(reply.status, 500);
    assert.deepEqual(await reply.json(), { error: "query_failed" });
    const heartbeat = s.calls.find(call => call.name === "record_heartbeat").args;
    assert.equal(heartbeat.p_ok, false);
    assert.equal(heartbeat.p_error, "query_failed");
    assert.equal(heartbeat.p_details.extratos_lidos, 2);
    assert.equal(heartbeat.p_details.parecer_amostrados, null);
    assert.ok(heartbeat.p_details.duration_ms >= 0);
    assert.equal(s.calls.some(call => call.name === "claim_ai_review"), false);
  }
});

test("a successful AI run returns an error when the heartbeat cannot be saved", async () => {
  const statements = { read: 2, failed: 0, sampled: 3, claimed: 2, sampleLimit: 40 };
  const s = setup({ approvalError: false, heartbeatError: { code: "08006" }, statements });
  const reply = await s.post();
  assert.equal(reply.status, 503);
  const body = await reply.json();
  assert.equal(body.error, "heartbeat_persistence_failed");
  assert.equal(body.ok, false);
  assert.equal(body.reviewed, 1);
  assert.equal(body.approved, 1);
  assert.equal(body.failed, 0);
  assert.equal(body.usage.length, 1);
  assert.deepEqual(body.statements, statements);
  assert.equal(s.calls.filter(call => call.name === "record_heartbeat").length, 1);
});

test("the cron records separately bounded queue samples, claimed counts and durations", async () => {
  const pending = Array.from({ length: 50 }, (_, index) => ({ id: `app-${index}`, store_id: "store-1" }));
  const s = setup({ pending, approvalError: false, statements: { read: 2, failed: 0, sampled: 4, claimed: 3, sampleLimit: 40 } });
  const response = await s.post();
  assert.equal(response.status, 200);
  const details = s.calls.find(call => call.name === "record_heartbeat").args.p_details;
  assert.equal(details.parecer_amostrados, 50);
  assert.equal(details.parecer_limite_amostra, 50);
  assert.equal(details.parecer_reservados, 3);
  assert.equal(details.extratos_amostrados, 4);
  assert.equal(details.extratos_limite_amostra, 40);
  assert.equal(details.extratos_reservados, 3);
  assert.ok(details.duracao_ms >= details.extratos_ms + details.parecer_ms);
  assert.doesNotMatch(JSON.stringify(details), /app-\d|store-1/);
});

test("an AI approval cannot bypass a missing required document", async () => {
  const s = setup({ documents: completeDocuments.filter(document => document.document_type !== "identity"), approvalError: false });
  await s.post();
  const review = s.calls.find(call => call.table === "application_ai_reviews" && call.insert).insert;
  assert.equal(review.recommendation, "request_info");
  assert.equal(review.documents_ok, false);
  assert.equal(review.documents_read_complete, false);
  assert.equal(s.calls.some(call => call.name === "auto_approve_application"), false);
});

test("an AI approval cannot bypass a required document that failed to download", async () => {
  const s = setup({ unreadPaths: ["statement-0"], approvalError: false });
  await s.post();
  const review = s.calls.find(call => call.table === "application_ai_reviews" && call.insert).insert;
  assert.equal(review.recommendation, "request_info");
  assert.equal(review.documents_ok, false);
  assert.equal(review.documents_read_complete, false);
  assert.equal(s.calls.some(call => call.name === "auto_approve_application"), false);
});

test("an AI approval reaches the database only after every required document is read", async () => {
  const s = setup({ approvalError: false });
  await s.post();
  const review = s.calls.find(call => call.table === "application_ai_reviews" && call.insert).insert;
  assert.equal(review.documents_read_complete, true);
  assert.equal(review.documents_ok, true);
  assert.equal(s.calls.some(call => call.name === "auto_approve_application"), true);
});

test("a stored file whose real bytes differ from the declared type is not sent to the AI and blocks auto-approval", async () => {
  const s = setup({ approvalError: false, storedBytes: { "statement-1": [0x4d, 0x5a, 0x90, 0x00] } });
  await s.post();
  const review = s.calls.find(call => call.table === "application_ai_reviews" && call.insert).insert;
  assert.equal(review.documents_read_complete, false);
  assert.equal(review.recommendation, "request_info");
  assert.equal(s.calls.some(call => call.name === "auto_approve_application"), false);
});

test("the AI budget uses the downloaded size, not the size declared by the uploader", async () => {
  const oversized = [...MAGIC["image/jpeg"], ...new Array(3_700_000).fill(0)];
  const s = setup({ approvalError: false, storedBytes: { identity: oversized } });
  await s.post();
  const review = s.calls.find(call => call.table === "application_ai_reviews" && call.insert).insert;
  assert.equal(review.documents_read_complete, false);
  assert.equal(s.calls.some(call => call.name === "auto_approve_application"), false);
});

test("the host cron schedules the selected OpenAI or Anthropic provider", () => {
  const cron = readSource(new URL("../deploy/cron.sh", import.meta.url));
  assert.match(cron, /gpt-\*\)[\s\S]*OPENAI_API_KEY/);
  assert.match(cron, /claude-\*\)[\s\S]*ANTHROPIC_API_KEY/);
});
