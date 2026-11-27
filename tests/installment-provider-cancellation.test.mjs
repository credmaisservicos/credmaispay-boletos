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
    return { data: { reservation_id: "reservation", charge_ids: [chargeId], automatic_charge_ids: [], authorization: null }, error: null };
  } };
  assert.equal(await cancelInstallmentCharges(client, "installment"), null);
  assert.deepEqual(events, [["reserve_installment_cancellation", { p_installment_id: "installment" }], ["cancel", chargeId]]);
  result = true;
  assert.equal(await cancelInstallmentCharges(client, "installment"), "reservation");
  assert.deepEqual(events.at(-1), ["verify_installment_cancellation", { p_reservation_id: "reservation", p_charge_ids: [chargeId] }]);
});

function automaticCancellation({ chargeIds, automaticIds, authorization, readAsaas }) {
  const events = [];
  const { cancelInstallmentCharges } = loadTs("src/lib/bank/installment-cancellation.ts", {
    "@/lib/bank/asaas-api": { asaasRequest: async (_config, path) => {
      events.push(path);
      return readAsaas(path);
    } },
    "@/lib/bank/asaas": {
      getBankConfig: () => ({ environment: "sandbox" }),
      cancelOpenCharge: async (_config, charge) => { events.push(`cancel ${charge}`); return true; },
    },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => ({ rpc: async name => { events.push(name); return { error: null }; } }) },
  });
  const data = { reservation_id: "reservation", charge_ids: chargeIds, automatic_charge_ids: automaticIds, authorization };
  return { events, run: () => cancelInstallmentCharges({ rpc: async () => ({ data, error: null }) }, "installment") };
}

const authorization = {
  environment: "sandbox", id: "00f532c9-e13b-4843-9a48-ad141c4cb87c", customer: "cus_qa", due_on: "2026-12-25",
};

test("a future MANUAL cycle can be cancelled without touching the live mandate or its siblings", async () => {
  let mode = "MANUAL";
  let dueDate = "2026-11-25";
  const harness = automaticCancellation({ chargeIds: [], automaticIds: [], authorization, readAsaas: path => {
    if (path.includes("/authorizations/")) return { id: authorization.id, customerId: authorization.customer, paymentCreationMode: mode };
    assert.ok(path.includes(`authorizationId=${authorization.id}`));
    return { hasMore: false, data: [{ dueDate, paymentId: "pay_sibling", authorization: { id: authorization.id } }] };
  } });
  assert.equal(await harness.run(), "reservation");
  assert.equal(harness.events.at(-1), "verify_installment_cancellation");
  assert.equal(harness.events.some(event => event.startsWith("cancel ")), false);

  harness.events.length = 0;
  dueDate = authorization.due_on;
  assert.equal(await harness.run(), null);
  assert.equal(harness.events.includes("verify_installment_cancellation"), false);
  mode = "SUBSCRIPTION";
  dueDate = "2026-11-25";
  assert.equal(await harness.run(), null);
  assert.equal(harness.events.includes("verify_installment_cancellation"), false);
});

test("the same target requires a complete terminal instruction listing before and after the verified removal", async () => {
  const chargeId = "asaas:sandbox:pay_target";
  let statuses = ["SCHEDULED"];
  let read = 0;
  const harness = automaticCancellation({ chargeIds: [chargeId], automaticIds: [chargeId], authorization: null, readAsaas: path => {
    assert.ok(path.includes("paymentId=pay_target"));
    const status = statuses[read++];
    return { hasMore: false, data: status ? [{ id: authorization.id, paymentId: "pay_target", status }] : [] };
  } });
  assert.equal(await harness.run(), null);
  assert.equal(harness.events.some(event => event.startsWith("cancel ")), false);
  read = 0;
  statuses = [];
  assert.equal(await harness.run(), null);
  assert.equal(harness.events.some(event => event.startsWith("cancel ")), false);
  read = 0;
  statuses = ["REFUSED", "AWAITING_REQUEST"];
  assert.equal(await harness.run(), null);
  assert.equal(harness.events.includes("verify_installment_cancellation"), false);
  read = 0;
  statuses = ["REFUSED", "CANCELLED"];
  assert.equal(await harness.run(), "reservation");
  assert.deepEqual(harness.events.slice(-4), [
    "/pix/automatic/paymentInstructions?paymentId=pay_target&limit=100", `cancel ${chargeId}`,
    "/pix/automatic/paymentInstructions?paymentId=pay_target&limit=100", "verify_installment_cancellation",
  ]);
});
