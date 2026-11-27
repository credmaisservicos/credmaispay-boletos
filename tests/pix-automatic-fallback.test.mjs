import assert from "node:assert/strict";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";

const item = "80488f08-dd75-4bf3-85a3-bf4ee1e8986e";
const instruction = "a5b35676-7919-4f4c-a953-d50cb9e4cc35";
const authorization = "9ecad068-8100-48e6-a2b5-0626ca0f3340";
const evidence = { id: instruction, paymentId: "pay_abc", authorization: { id: authorization }, status: "REFUSED" };

function setup({ status = "OVERDUE", schedule = [evidence], hasMore = false, expiration = "2099-01-01T00:00:00Z", operation = `pix-automatico-${item}`, result = "ready" } = {}) {
  const provider = [], writes = [];
  const query = { select: () => query, eq: () => query, maybeSingle: async () => ({ data: {
    id: "qa-operation", operation_key: operation, target_reference: `installment:${item}`, billing_type: "PIX",
    customer_id: "cus_abc", external_reference: "cmp_abc", amount_cents: 1000,
  } }) };
  const admin = { from: () => query, rpc: async (name, args) => { writes.push([name, args]); return { data: result }; } };
  const { publishAutomaticPixFallback } = loadTs("src/lib/bank/pix-automatic-fallback.ts", {
    "@/lib/bank/asaas-api": {
      asaasRequest: async (_config, path) => {
        provider.push(path);
        if (path.includes("paymentInstructions?")) return { data: schedule, hasMore };
        if (path.endsWith("pixQrCode")) return { payload: "provider-only-pix-code", expirationDate: expiration };
        return evidence;
      },
      getPayment: async () => ({ id: "pay_abc", status, billingType: "PIX", value: 11, originalValue: 10, customer: "cus_abc", externalReference: "cmp_abc" }),
      amountToCents: value => Math.round(Number(value) * 100),
    },
  });
  return { run: (type, id) => publishAutomaticPixFallback(admin, { environment: "sandbox" }, type, id), provider, writes };
}

test("a failed debit exposes only the Pix QR for its original overdue charge", async () => {
  const s = setup();
  assert.equal(await s.run("PIX_AUTOMATIC_RECURRING_PAYMENT_INSTRUCTION_REFUSED", instruction), "ready");
  assert.equal(s.provider[0], `/pix/automatic/paymentInstructions/${instruction}`);
  assert.match(s.provider[1], /paymentId=pay_abc/);
  assert.equal(s.provider[2], "/payments/pay_abc/pixQrCode");
  assert.deepEqual(s.writes, [["attach_automatic_pix_fallback", {
    p_operation: "qa-operation", p_authorization: authorization, p_instruction: instruction,
    p_remote_id: "pay_abc", p_amount_cents: 1100, p_code: "provider-only-pix-code", p_expiry: "2099-01-01T00:00:00.000Z",
  }]]);
});

test("a later overdue event can recover a refusal that arrived before the due date", async () => {
  const s = setup({ status: "PENDING" });
  assert.equal(await s.run("PIX_AUTOMATIC_RECURRING_PAYMENT_INSTRUCTION_REFUSED", instruction), "awaiting_overdue");
  assert.equal(s.writes.length, 0);
  const later = setup();
  assert.equal(await later.run("PAYMENT_OVERDUE", "pay_abc"), "ready");
  assert.equal(later.writes.length, 1);
});

test("active or incomplete instructions and expired codes are left for confirmation", async () => {
  for (const options of [
    { schedule: [evidence, { ...evidence, status: "SCHEDULED" }] }, { hasMore: true }, { expiration: "2000-01-01T00:00:00Z" }, { operation: "not-automatic" },
  ]) {
    const s = setup(options);
    assert.notEqual(await s.run("PAYMENT_OVERDUE", "pay_abc"), "ready");
    assert.equal(s.writes.length, 0);
  }
});
