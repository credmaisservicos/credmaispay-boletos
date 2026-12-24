import test from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { readFileSync } from "node:fs";
import { loadTs } from "./_ts-module.mjs";
import { readSource } from "./_source.mjs";

function setup({ remoteStatus = "CREATED", cancelError = null, operationState = "uncertain", operationAgeMs = 0, apiContractId } = {}) {
  const writes = [];
  const providerCalls = [];
  let remotelyCancelled = false;
  const operation = {
    id: "operation-1", creator: "creator-1", environment: "production", kind: "authorization",
    external_reference: "CM01234567890123456789012345678901", target_reference: "pix-auto-entry:00000000-0000-4000-8000-000000000001",
    state: operationState, remote_id: null, created_at: new Date(Date.now() - operationAgeMs).toISOString(),
  };
  const webhook = {
    event_id: "production:evt_1", event_type: "PIX_AUTOMATIC_RECURRING_AUTHORIZATION_CREATED", remote_id: "00000000-0000-4000-8000-000000000002",
    processed_at: null, received_at: new Date().toISOString(),
  };
  const tables = { asaas_webhook_log: webhook, pix_automatic_authorizations: null, asaas_operations: operation };
  const admin = {
    from(table) {
      const filters = {};
      let mode = "read", payload, single = false;
      const query = {
        upsert(data) { writes.push({ table, kind: "upsert", data }); return query; },
        insert(data) { writes.push({ table, kind: "insert", data }); return query; },
        update(data) { mode = "update"; payload = data; return query; },
        select() { return query; },
        eq(key, value) { filters[key] = value; return query; },
        in(key, value) { filters[key] = value; return query; },
        maybeSingle() { single = true; return query; },
        then(resolve, reject) {
          if (mode === "update") {
            const row = tables[table];
            const matches = row && Object.entries(filters).every(([key, value]) => key === "state"
              ? (Array.isArray(value) ? value.includes(row[key]) : row[key] === value)
              : row[key] === value);
            if (matches) Object.assign(row, payload);
            writes.push({ table, kind: "update", data: payload, filters });
            return Promise.resolve({ data: single && matches ? { id: row.id } : null, error: null }).then(resolve, reject);
          }
          const row = tables[table];
          const matches = row && Object.entries(filters).every(([key, value]) => row[key] === value);
          return Promise.resolve({ data: matches ? row : null, error: null }).then(resolve, reject);
        },
      };
      return query;
    },
  };
  const routeSource = readFileSync(new URL("../src/app/api/webhooks/asaas/route.ts", import.meta.url), "utf8"); // raw: compiled
  const js = ts.transpileModule(routeSource, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
  const module = { exports: {} };
  const overrides = {
    "next/server": { NextResponse: { json: Response.json } },
    "@/lib/bank/asaas": { getBankConfig: () => ({ environment: "production", apiKey: "api" }), verifyAsaasWebhook: () => true },
    "@/lib/bank/asaas-api": {
      getPixAutomaticAuthorization: async id => ({ id, status: remotelyCancelled ? "CANCELLED" : remoteStatus,
        ...(apiContractId === undefined ? { contractId: operation.external_reference } : apiContractId ? { contractId: apiContractId } : {}) }),
      asaasRequest: async (...args) => { providerCalls.push(args); if (cancelError) throw cancelError; remotelyCancelled = true; return { id: webhook.remote_id, status: "CANCELLED" }; },
    },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => admin },
    "@/lib/http/bounded-body": { readBoundedJson: request => request.json(), BodyTooLargeError: class extends Error {} },
    "@/lib/logger": { logger: { error() {}, warn() {} } },
  };
  overrides["@/lib/bank/asaas-webhook"] = loadTs("src/lib/bank/asaas-webhook.ts", overrides);
  new Function("require", "module", "exports", "process", js)(name => overrides[name] ?? {}, module, module.exports, { env: { ASAAS_WEBHOOK_TOKEN: "x".repeat(40) } });
  const event = { id: "evt_1", event: "PIX_AUTOMATIC_RECURRING_AUTHORIZATION_CREATED", authorization: { id: webhook.remote_id, contractId: operation.external_reference } };
  return { operation, providerCalls, writes, post: () => module.exports.POST(new Request("https://app.test/api/webhooks/asaas", {
    method: "POST", body: JSON.stringify(event), headers: { "Content-Type": "application/json" },
  })) };
}

test("an unmatched created authorization is cancelled and releases its uncertain operation", async () => {
  const s = setup();
  const response = await s.post();
  assert.equal(response.status, 200);
  assert.equal((await response.json()).outcome, "authorization_reconciled_cancelled");
  assert.deepEqual(s.providerCalls.map(([, path, method]) => [path, method]), [["/pix/automatic/authorizations/00000000-0000-4000-8000-000000000002", "DELETE"]]);
  assert.equal(s.operation.state, "rejected");
  assert.equal(s.operation.remote_id, null);
});

test("an uncertain authorization is not released when Asaas cancellation fails", async () => {
  const s = setup({ cancelError: Object.assign(new Error("timeout"), { ambiguous: true }) });
  const response = await s.post();
  assert.equal(response.status, 503);
  assert.equal(s.operation.state, "uncertain");
  assert.equal(s.operation.remote_id, null);
  assert.equal(s.writes.some(write => write.table === "asaas_webhook_log" && write.kind === "update" && write.data.processed_at), false);
});

test("an active unmatched authorization stays blocked and creates a visible operator anomaly", async () => {
  const s = setup({ remoteStatus: "ACTIVE" });
  const response = await s.post();
  assert.equal(response.status, 200);
  assert.equal((await response.json()).outcome, "operator_review_authorization");
  assert.equal(s.providerCalls.length, 0);
  assert.equal(s.operation.state, "uncertain");
  assert.equal(s.operation.remote_id, "00000000-0000-4000-8000-000000000002");
  assert.ok(s.writes.some(write => write.table === "asaas_webhook_anomalies" && write.data.reason === "pix_automatic_authorization_unmatched"));
});

test("a recent creating claim waits for the original request before recovery", async () => {
  const s = setup({ operationState: "creating", operationAgeMs: 5_000 });
  const response = await s.post();
  assert.equal(response.status, 503);
  assert.equal(s.providerCalls.length, 0);
  assert.equal(s.operation.state, "creating");
});

test("a stale creating claim is recovered only after the payment reservation timeout", async () => {
  const s = setup({ operationState: "creating", operationAgeMs: 11 * 60_000 });
  const response = await s.post();
  assert.equal(response.status, 200);
  assert.equal((await response.json()).outcome, "authorization_reconciled_cancelled");
  assert.equal(s.providerCalls.length, 1);
  assert.equal(s.operation.state, "rejected");
});

test("the authenticated Asaas event contractId recovers an authorization when GET omits it", async () => {
  const s = setup({ apiContractId: null });
  const response = await s.post();
  assert.equal(response.status, 200);
  assert.equal((await response.json()).outcome, "authorization_reconciled_cancelled");
  assert.equal(s.operation.state, "rejected");
});
