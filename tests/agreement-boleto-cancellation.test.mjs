import assert from "node:assert/strict";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";

function setup(canCancel) {
  const calls = [];
  const admin = { rpc: async (name, args) => { calls.push({ name, args }); return { error: null }; } };
  const { prepareAgreementBoletos } = loadTs("src/lib/bank/agreement-boletos.ts", {
    "@/lib/bank/asaas": { getBankConfig: () => ({ environment: "sandbox" }) },
    "@/lib/bank/reserved-boletos": { cancelReservedBoletos: async (_admin, _config, id, ids) => {
      calls.push({ name: "cancel", id, ids });
      return canCancel;
    } },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => admin },
  });
  const client = { rpc: async (name, args) => {
    calls.push({ name, args });
    return { data: { reservation_id: "claim", boleto_charge_ids: ["asaas:sandbox:pay_1"] } };
  } };
  return { calls, prepare: () => prepareAgreementBoletos(client, { p_sale_id: "sale", p_installment_ids: ["item"] }) };
}

test("agreement cancels only the reserved boletos before finalization", async () => {
  const { calls, prepare } = setup(true);
  const claim = await prepare();
  assert.equal(claim.id, "claim");
  assert.deepEqual(calls.map(call => call.name), ["reserve_agreement_boletos", "cancel"]);
  await claim.release();
  assert.equal(calls.at(-1).name, "release_sale_payment_creation");
});

test("failed boleto cancellation releases the agreement reservation and stops finalization", async () => {
  const { calls, prepare } = setup(false);
  assert.equal(await prepare(), null);
  assert.deepEqual(calls.map(call => call.name), ["reserve_agreement_boletos", "cancel", "release_sale_payment_creation"]);
});

function agreementClosure(charges, providerClosed) {
  const calls = [];
  const { closeAgreementCharges } = loadTs("src/lib/bank/agreement-boletos.ts", {
    "@/lib/bank/asaas": {
      getBankConfig: () => ({ environment: "sandbox" }),
      cancelOpenCharge: async (_config, id) => { calls.push(["provider", id]); return providerClosed; },
    },
    "@/lib/bank/reserved-boletos": {},
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => ({
      rpc: async (name, args) => { calls.push([name, args.p_charge_id]); return { error: null }; },
    }) },
  });
  return { calls, close: () => closeAgreementCharges({ rpc: async () => ({ data: charges, error: null }) }, "agreement") };
}

test("closing an agreement records only provider-confirmed cancellations", async () => {
  const charge = "asaas:sandbox:pay_agreement";
  const success = agreementClosure([charge], true);
  assert.equal(await success.close(), true);
  assert.deepEqual(success.calls, [["provider", charge], ["reconcile_cancelled_agreement_charge", charge]]);

  const alreadyPaid = agreementClosure([charge], false);
  assert.equal(await alreadyPaid.close(), false);
  assert.deepEqual(alreadyPaid.calls, [["provider", charge]]);
});

test("an agreement can close without charges and rejects mixed environments before making requests", async () => {
  const noCharges = agreementClosure([], false);
  assert.equal(await noCharges.close(), true);
  assert.deepEqual(noCharges.calls, []);

  const wrongEnvironment = agreementClosure(["asaas:sandbox:pay_1", "asaas:production:pay_2"], true);
  assert.equal(await wrongEnvironment.close(), false);
  assert.deepEqual(wrongEnvironment.calls, []);
});
