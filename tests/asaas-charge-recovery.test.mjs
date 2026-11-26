import assert from "node:assert/strict";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";

const op = { id: "op", creator: "attempt", external_reference: "cmp_uncertain", environment: "sandbox",
  customer_id: "cus_expected", billing_type: "BOLETO", amount_cents: 5000 };
const payment = { id: "pay_found", externalReference: op.external_reference, customer: op.customer_id, billingType: "BOLETO", value: 50 };

function setup(list) {
  const calls = [];
  const recovery = loadTs("src/lib/bank/asaas-charge-recovery.ts", {
    "@/lib/bank/asaas-api": {
      asaasRequest: async (_config, path) => { calls.push(path); if (list instanceof Error) throw list; return list; },
      paymentData: value => value,
      amountToCents: value => Math.round(value * 100),
    },
    "@/lib/logger": { logger: { warn() {} } },
  });
  const admin = { rpc: async (name, args) => { calls.push({ name, args }); return { data: args.p_remote_id ? "linked" : "checked" }; } };
  return { calls, run: (mode, row = op) => recovery.reconcileUncertainCharge(admin, { environment: "sandbox" }, row, mode, null) };
}

test("absence is recorded only after a complete empty Asaas response", async () => {
  const { run, calls } = setup({ data: [], hasMore: false, totalCount: 0 });
  assert.deepEqual(await run("confirm_absent"), { status: "checked" });
  assert.equal(calls[0], "/payments?externalReference=cmp_uncertain&limit=100");
  assert.deepEqual(calls[1], { name: "reconcile_uncertain_asaas_charge", args: {
    p_operation: "op", p_creator: "attempt", p_environment: "sandbox", p_remote_id: null, p_actor: null,
  } });
});

test("an incomplete Asaas result or timeout cannot attest absence", async () => {
  for (const list of [new Error("timeout"), { data: [], hasMore: true }, { data: [], hasMore: false, totalCount: 1 }, { data: [] }]) {
    const { run, calls } = setup(list);
    assert.equal((await run("confirm_absent")).status, "unavailable");
    assert.equal(calls.length, 1);
  }
});

test("inspect is read-only and only a verified match can be linked", async () => {
  const { run, calls } = setup({ data: [payment], hasMore: false });
  assert.deepEqual(await run("inspect"), { status: "found", chargeId: "pay_found" });
  assert.equal(calls.length, 1);
  assert.deepEqual(await run("link"), { status: "linked" });
  assert.equal(calls.at(-1).args.p_remote_id, "pay_found");
  for (const row of [{ ...payment, customer: "cus_other" }, { ...payment, value: 55 }]) {
    const mismatch = setup({ data: [row], hasMore: false });
    assert.equal((await mismatch.run("link")).status, "unavailable");
    assert.equal(mismatch.calls.length, 1);
  }
});

test("confirming absence never rejects a payment that actually exists", async () => {
  const { run, calls } = setup({ data: [payment], hasMore: false });
  assert.deepEqual(await run("confirm_absent"), { status: "found", chargeId: "pay_found" });
  assert.equal(calls.length, 1);
});
