import assert from "node:assert/strict";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";

function setup({ cancel = true } = {}) {
  const calls = [];
  const payoff = {
    sale_id: "sale-1", protocol: "QA-1", payer_name: "Cliente QA", payer_cpf: "00000000191", payer_email: null,
    original_cents: 15000, discount_cents: 0, amount_cents: 15000, items: [], last_charge_id: "asaas:production:pay_old",
    pix_copy_paste: null, pix_expires_at: null,
  };
  const admin = { rpc: async (name, args) => {
    calls.push({ type: "rpc", name, args });
    if (name === "reserve_sale_payoff") return { data: { reservation_id: "claim-1", amount_cents: 15000, previous_charge_id: payoff.last_charge_id }, error: null };
    return { data: null, error: null };
  } };
  const api = loadTs("src/lib/bank/payoff-charge.ts", {
    "server-only": {},
    "@/lib/bank/asaas": {
      getBankConfig: () => ({ environment: "production" }),
      cancelOpenCharge: async (_config, id) => { calls.push({ type: "cancel", id }); return cancel; },
      createPixCharge: async (_config, input) => { calls.push({ type: "create", input }); return { id: "asaas:production:pay_new", copyPaste: "pix-new", expiresAt: "2026-11-23T12:00:00Z" }; },
    },
    "@/lib/customer/session": { customerRpc: async () => payoff },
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

test("payoff does not issue a second Pix when the previous charge cannot be confirmed cancelled", async () => {
  const { api, calls } = setup({ cancel: false });
  const result = await api.issuePayoffPix("token", "sale-1");
  assert.deepEqual(result, { ok: false, reason: "failed" });
  assert.equal(calls.some(call => call.type === "create"), false);
  assert.ok(calls.some(call => call.type === "rpc" && call.name === "release_sale_payment_creation"));
});
