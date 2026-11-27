import assert from "node:assert/strict";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";

const config = { environment: "sandbox", apiKey: "fixture" };
const next = { NextResponse: { json: (data, init) => Response.json(data, init) } };
const bank = { getBankConfig: () => config, verifyAsaasWebhook: () => true };
const auth = { bearerMatches: () => true };
const event = { event_id: "sandbox:first", lease_id: "11111111-1111-4111-8111-111111111111",
  event_type: "PIX_AUTOMATIC_RECURRING_AUTHORIZATION_CREATED", remote_id: "auth_first", contract_id: "order1",
  received_at: "2026-11-26T01:00:00.000Z", processed_at: null };

function setup(createProcessor, rpc) {
  const calls = [];
  const overrides = {
    "next/server": next,
    "@/lib/bank/asaas": bank,
    "@/lib/bank/asaas-webhook": { processAsaasWebhook: createProcessor },
    "@/lib/security/secret": auth,
    "@/lib/http/bounded-body": { readBoundedJson: (request) => request.json() },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => ({ rpc: async (name, args) => {
      calls.push([name, args]);
      return rpc(name, args);
    } }) },
  };
  const env = { ASAAS_WEBHOOK_TOKEN: "fixture", ASAAS_WEBHOOK_QUEUE_ENABLED: "1" };
  return { calls,
    post: loadTs("src/app/api/webhooks/asaas/route.ts", overrides, env).POST,
    cron: () => loadTs("src/app/api/cron/asaas-webhooks/route.ts", overrides, env).POST(new Request("https://app.test/api/cron/asaas-webhooks", { method: "POST" })),
  };
}

test("receipt acknowledges durable queueing without trying to settle or storing complete request documents", async () => {
  const app = setup(() => assert.fail("no financial work in receipt"), () => ({ data: "queued", error: null }));
  const response = await app.post(new Request("https://app.test/api/webhooks/asaas", { method: "POST", body: JSON.stringify({
    id: "first", event: event.event_type, authorization: { id: event.remote_id, contractId: "order1", name: "personal" }, extra: "private",
  }) }));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { outcome: "queued" });
  assert.deepEqual(app.calls, [["enqueue_asaas_webhook", { p_environment: "sandbox", p_event_id: event.event_id,
    p_event_type: event.event_type, p_remote_id: event.remote_id, p_contract_id: "order1" }]]);
});

test("receipt reports a failure to persist even when the processor is inactive", async () => {
  const app = setup(() => assert.fail("no financial work in receipt"), () => ({ data: null, error: { code: "failed" } }));
  const response = await app.post(new Request("https://app.test/api/webhooks/asaas", { method: "POST", body: JSON.stringify({
    id: "first", event: "PAYMENT_RECEIVED", payment: { id: "pay_1" },
  }) }));
  assert.equal(response.status, 503);
});

test("worker records provider failures as retries without settling another event for the same lease", async () => {
  const app = setup(async ({ eventId, body, config: selected }) => {
    assert.equal(eventId, event.event_id);
    assert.equal(selected.environment, "sandbox");
    assert.deepEqual(body, { authorization: { contractId: "order1" } });
    return Response.json({ error: "internal text to keep private" }, { status: 503 });
  }, (name) => ({ data: name === "claim_asaas_webhooks" ? [event] : true, error: null }));
  const response = await app.cron();
  assert.equal(response.status, 503);
  assert.ok(app.calls.some(([name, args]) => name === "finish_asaas_webhook" && args.p_lease_id === event.lease_id
    && args.p_event_id === event.event_id && args.p_outcome === null));
  assert.doesNotMatch(await response.text(), /internal text|order1|auth_first/);
});

test("worker completes through the lease and reports successful processing", async () => {
  const app = setup(async ({ finish }) => {
    assert.equal(await finish("authorization_active"), true);
    return Response.json({ outcome: "authorization_active" });
  }, (name) => ({ data: name === "claim_asaas_webhooks" ? [event] : true, error: null }));
  const response = await app.cron();
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { claimed: 1, completed: 1, failed: 0 });
  assert.deepEqual(app.calls.filter(([name]) => name === "finish_asaas_webhook"), [["finish_asaas_webhook", {
    p_event_id: event.event_id, p_lease_id: event.lease_id, p_outcome: "authorization_active",
  }]]);
});
