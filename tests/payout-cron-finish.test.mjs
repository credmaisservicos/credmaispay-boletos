import assert from "node:assert/strict";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";

function setup({ grouped = true } = {}) {
  const calls = [];
  let providerCalls = 0;
  const admin = {
    from() {
      const query = {
        select() { return query; },
        eq() { return query; },
        async maybeSingle() { return { data: { payout_daily_batch: grouped }, error: null }; },
      };
      return query;
    },
    async rpc(name, args) {
      calls.push({ name, args });
      if (name === "claim_store_payout_batches") return { data: grouped ? [{
        batch_id: "batch-1", store_id: "store-1", amount_cents: 5000, payout_method: "pix",
        payout_destination: "pix@example.test", payout_pix_key_type: "email", store_name: "Loja teste",
        payout_count: 1, key_generation: 0,
      }] : [], error: null };
      if (name === "finish_store_payout_batch") return { data: null, error: { code: "XX000" } };
      if (name === "claim_store_payouts") return { data: grouped ? [] : [{
        payout_id: "payout-1", store_id: "store-1", amount_cents: 5000, payout_method: "pix",
        payout_destination: "pix@example.test", payout_pix_key_type: "email", store_name: "Loja teste",
        protocol: "CP-1", source: "installment", installment_number: 1, key_generation: 0,
      }], error: null };
      if (name === "finish_store_payout") return { data: null, error: { code: "XX000" } };
      return { data: null, error: null };
    },
  };
  class BankError extends Error { constructor(code, status, ambiguous) { super(code); Object.assign(this, { code, status, ambiguous }); } }
  const route = loadTs("src/app/api/cron/repasses/route.ts", {
    "next/server": { NextResponse: { json: Response.json } },
    "@/lib/bank/asaas": { BankError, createPixPayout: async () => { providerCalls++; return { id: "transfer-1", status: "completed" }; }, createTransfer: async () => { throw Error("unexpected transfer"); }, getBankConfig: () => ({}) },
    "@/lib/bank/asaas-api": {},
    "@/lib/logger": { logger: { error() {} } },
    "@/lib/push/send": { pushPayoutNotices: async () => 0 },
    "@/lib/security/secret": { bearerMatches: value => value === "Bearer test-secret" },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => admin },
  }, { CRON_SECRET: "test-secret" });
  return {
    calls,
    get providerCalls() { return providerCalls; },
    post: () => route.POST(new Request("https://app.test/api/cron/repasses", { method: "POST", headers: { authorization: "Bearer test-secret" } })),
  };
}

test("a provider transfer whose payout state cannot be saved reports cron failure", async () => {
  const scenario = setup();
  const response = await scenario.post();
  const heartbeat = scenario.calls.find(call => call.name === "record_heartbeat");

  assert.equal(scenario.providerCalls, 1, "the provider operation is submitted once");
  assert.equal(heartbeat.args.p_ok, false);
  assert.equal(heartbeat.args.p_error, "payout_state_update_failed");
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error, "payout_state_update_failed");
});

test("an individual transfer whose payout state cannot be saved reports cron failure", async () => {
  const scenario = setup({ grouped: false });
  const response = await scenario.post();
  const heartbeat = scenario.calls.find(call => call.name === "record_heartbeat");

  assert.equal(scenario.providerCalls, 1, "the provider operation is submitted once");
  assert.equal(heartbeat.args.p_ok, false);
  assert.equal(heartbeat.args.p_error, "payout_state_update_failed");
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error, "payout_state_update_failed");
});
