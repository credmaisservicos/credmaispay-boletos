import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";

function setup({ cancel = true, active = false, attachError = null } = {}) {
  const calls = [];
  const payoff = {
    sale_id: "sale-1", protocol: "QA-1", payer_name: "Cliente QA", payer_cpf: "00000000191", payer_email: null,
    original_cents: 15000, discount_cents: 0, amount_cents: 15000, items: [], last_charge_id: "asaas:production:pay_old",
    pix_copy_paste: active ? "pix-existing" : null,
    pix_expires_at: active ? new Date(Date.now() + 60 * 60_000).toISOString() : null,
  };
  const admin = { rpc: async (name, args) => {
    calls.push({ type: "rpc", name, args });
    if (name === "reserve_sale_payoff") return { data: { reservation_id: "claim-1", amount_cents: 15000, previous_charge_id: payoff.last_charge_id }, error: null };
    if (name === "attach_customer_app_sale_payoff_charge") return { data: null, error: attachError };
    return { data: null, error: null };
  } };
  const api = loadTs("src/lib/bank/payoff-charge.ts", {
    "server-only": {},
    "@/lib/bank/asaas": {
      getBankConfig: () => ({ environment: "production" }),
      cancelOpenCharge: async (_config, id) => { calls.push({ type: "cancel", id }); return cancel; },
      createPixCharge: async (_config, input) => { calls.push({ type: "create", input }); return { id: "asaas:production:pay_new", copyPaste: "pix-new", expiresAt: "2026-11-23T12:00:00Z" }; },
    },
    "@/lib/customer/session": { customerRpc: async () => payoff, sha256: value => createHash("sha256").update(value).digest("hex") },
    "@/lib/logger": { logger: { warn() {}, error() {} } },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => admin },
  });
  return { api, calls };
}

test("payoff cancels the previous Asaas Pix before creating a replacement", async () => {
  const { api, calls } = setup();
  const result = await api.issuePayoffPix("token", "sale-1");
  assert.equal(result.ok, true);
  assert.deepEqual(calls.filter(call => call.type === "cancel").map(call => call.id), ["asaas:production:pay_old"]);
  assert.ok(calls.findIndex(call => call.type === "cancel") < calls.findIndex(call => call.type === "create"));
});

test("a new payoff's attachment carries the validated customer session and the confirmed charge", async () => {
  const { api, calls } = setup();
  assert.equal((await api.issuePayoffPix("customer-session", "sale-1")).ok, true);
  const attached = calls.find(call => call.type === "rpc" && call.name === "attach_customer_app_sale_payoff_charge");
  assert.deepEqual(attached?.args, {
    p_session_hash: createHash("sha256").update("customer-session").digest("hex"),
    p_sale_id: "sale-1", p_reservation_id: "claim-1", p_charge_id: "asaas:production:pay_new",
    p_copy_paste: "pix-new", p_expires_at: "2026-11-23T12:00:00Z", p_amount_cents: 15000,
  });
});

test("a reused payoff is returned without another attachment or provider call", async () => {
  const { api, calls } = setup({ active: true });
  const reply = await api.issuePayoffPix("customer-session", "sale-1");
  assert.equal(reply.pix.copyPaste, "pix-existing");
  assert.deepEqual(calls, []);
});

test("a missing instrumented RPC falls back to the original attachment", async () => {
  const { api, calls } = setup({ attachError: { code: "PGRST202" } });
  assert.equal((await api.issuePayoffPix("customer-session", "sale-1")).ok, true);
  const fallback = calls.at(-1);
  assert.equal(fallback?.name, "attach_reserved_sale_payoff_charge");
  assert.equal(fallback?.args.p_charge_id, "asaas:production:pay_new");
  assert.equal(Object.hasOwn(fallback.args, "p_session_hash"), false);
});

test("an ambiguous attachment error does not try a second attachment", async () => {
  const { api, calls } = setup({ attachError: { message: "network timeout" } });
  assert.deepEqual(await api.issuePayoffPix("customer-session", "sale-1"), { ok: false, reason: "failed" });
  assert.equal(calls.some(call => call.name === "attach_reserved_sale_payoff_charge"), false);
});

test("payoff does not issue a second Pix when the previous charge cannot be confirmed cancelled", async () => {
  const { api, calls } = setup({ cancel: false });
  const result = await api.issuePayoffPix("token", "sale-1");
  assert.deepEqual(result, { ok: false, reason: "failed" });
  assert.equal(calls.some(call => call.type === "create"), false);
  assert.ok(calls.some(call => call.type === "rpc" && call.name === "release_sale_payment_creation"));
});
