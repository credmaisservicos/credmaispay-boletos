import assert from "node:assert/strict";
import test from "node:test";
import * as crypto from "node:crypto";
import { loadTs } from "./_ts-module.mjs";

const unit = "00000000-0000-4000-8000-000000000001";
const endpoint = "00000000-0000-4000-8000-000000000002";
const id = "00000000-0000-4000-8000-000000000003";
const lease = "00000000-0000-4000-8000-000000000004";
const key = Buffer.alloc(32, 42);

function keyModule(environment = () => "test", env = {}) {
  return loadTs("src/lib/store/webhook-key.ts", { "server-only": {}, "node:crypto": crypto, "@/lib/store/api-auth": { apiEnvironment: environment } }, env);
}

test("a valid encryption key stays disabled outside the matching app/database environment", () => {
  const env = { STORE_WEBHOOKS_ENABLED: "true", STORE_WEBHOOK_ENCRYPTION_KEY: key.toString("hex") };
  assert.equal(keyModule(() => null, env).storeWebhookKey(), null);
  assert.deepEqual(keyModule(() => "test", env).storeWebhookKey(), key);
  assert.equal(keyModule(() => "test", { ...env, STORE_WEBHOOKS_ENABLED: "false" }).storeWebhookKey(), null);
});

test("webhook signing credentials are encrypted and bound to the unit and endpoint", () => {
  const { createStoreWebhookSecret, readStoreWebhookSecret } = keyModule();
  const { secret, box } = createStoreWebhookSecret(key, unit, endpoint);
  assert.match(secret, /^[0-9a-f]{64}$/);
  assert.match(box, /^v1\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{86}\.[A-Za-z0-9_-]{22}$/);
  assert.equal(box.includes(secret), false);
  assert.equal(readStoreWebhookSecret(key, unit, endpoint, box), secret);
  assert.equal(readStoreWebhookSecret(key, endpoint, unit, box), null);
  assert.equal(readStoreWebhookSecret(key, unit, id, box), null);
  assert.equal(readStoreWebhookSecret(Buffer.alloc(32, 43), unit, endpoint, box), null);
  const parts = box.split("."); parts[2] = (parts[2].startsWith("A") ? "B" : "A") + parts[2].slice(1);
  assert.equal(readStoreWebhookSecret(key, unit, endpoint, parts.join(".")), null);
  assert.notEqual(createStoreWebhookSecret(key, unit, endpoint).box, box);
});

test("the worker sends an immutable event only under its lease and never replies with the secret or destination", async () => {
  const keys = keyModule();
  const { secret, box } = keys.createStoreWebhookSecret(key, unit, endpoint);
  const event = { id, type: "parcela.paga", unit_id: unit, created_at: "2026-11-27T11:45:00Z", data: { installment_id: lease } };
  const endpointUrl = "https://erp-qa.example.invalid/hooks";
  const calls = [], sent = [];
  const { POST } = loadTs("src/app/api/cron/webhooks-lojas/route.ts", {
    "next/server": { NextResponse: Response }, "@/lib/security/secret": { bearerMatches: (header) => header === "Bearer synthetic-cron" },
    "@/lib/store/webhook-key": { ...keys, storeWebhookKey: () => key },
    "@/lib/store/webhook-transport": { sendStoreWebhook: async (request) => { sent.push(request); return { ok: true, status: 204 }; } },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => ({ rpc: async (name, args) => {
      calls.push([name, args]);
      return name === "claim_store_webhooks" ? { data: [{ delivery_id: id, lease_id: lease, store_id: unit, endpoint_id: endpoint,
        endpoint_url: endpointUrl, secret_box: box, event }] } : { data: true };
    } }) },
  });
  assert.equal((await POST(new Request("https://app.test/api/cron/webhooks-lojas", { method: "POST" }))).status, 401);
  assert.equal(calls.length, 0);
  const response = await POST(new Request("https://app.test/api/cron/webhooks-lojas", { method: "POST", headers: { authorization: "Bearer synthetic-cron" } }));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { claimed: 1, delivered: 1, failed: 0, unconfirmed: 0 });
  assert.deepEqual(sent, [{ url: endpointUrl, secret, body: JSON.stringify(event) }]);
  assert.deepEqual(calls[1], ["finish_store_webhook", { p_delivery_id: id, p_lease_id: lease, p_http_status: 204, p_error: null }]);
  assert.equal(JSON.stringify(calls).includes(secret), false);
  assert.equal(JSON.stringify(calls).includes(endpointUrl), false);
});
