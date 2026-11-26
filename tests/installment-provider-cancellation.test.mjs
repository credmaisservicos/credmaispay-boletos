import assert from "node:assert/strict";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";

test("an installment cancellation records proof only after Asaas confirms the unpaid cancellation", async () => {
  const events = [];
  const chargeId = "asaas:sandbox:pay_123";
  let result = false;
  const { cancelInstallmentCharges } = loadTs("src/lib/bank/installment-cancellation.ts", {
    "@/lib/bank/asaas": {
      getBankConfig: () => ({ environment: "sandbox" }),
      cancelOpenCharge: async (_config, charge) => { events.push(["cancel", charge]); return result; },
    },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => ({
      rpc: async (name, args) => { events.push([name, args]); return { error: null }; },
    }) },
  });
  const client = { rpc: async (name, args) => {
    events.push([name, args]);
    return { data: { reservation_id: "reservation", charge_ids: [chargeId] }, error: null };
  } };
  assert.equal(await cancelInstallmentCharges(client, "installment"), null);
  assert.deepEqual(events, [["reserve_installment_cancellation", { p_installment_id: "installment" }], ["cancel", chargeId]]);
  result = true;
  assert.equal(await cancelInstallmentCharges(client, "installment"), "reservation");
  assert.deepEqual(events.at(-1), ["verify_installment_cancellation", { p_reservation_id: "reservation", p_charge_ids: [chargeId] }]);
});
