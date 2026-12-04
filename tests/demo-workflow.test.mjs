import assert from "node:assert/strict";
import test from "node:test";
import { approveDemoApplication, buildDemoInstallments, completeDemoSale, markDemoInstallmentPaid, provideDemoInformation, registerDemoBoleto, rejectDemoApplication } from "../src/lib/demo/workflow.ts";
import { calculateInstallmentTerms, DEFAULT_PAYMENT_RATES_BPS } from "../src/lib/billing/payment-terms.ts";

const pending = {
  id: "CP-2841",
  storeId: "store-optica-central",
  status: "submitted",
  proposedPaymentFrequency: "monthly",
  proposedSaleAmountCents: 185000,
  proposedEntryCents: 35000,
  proposedInstallmentCount: 5,
};

test("operator approval charges the selected rate per installment on the full sale", () => {
  const approved = approveDemoApplication(pending, { addonRateBps: 500, validUntil: "2026-11-30" }, "2026-11-01");
  assert.equal(approved.status, "approved");
  assert.equal(approved.approvedTerms.paymentFrequency, "monthly");
  assert.equal(approved.approvedTerms.totalInstallmentsCents, 196250);
  assert.equal(approved.approvedTerms.installmentCents, 39250);
});

test("monthly R$ 1,000 sale in 10 installments is R$ 229.90 each", () => {
  const terms = calculateInstallmentTerms({ saleAmountCents: 100000, entryCents: 0, count: 10, rateBps: 1299 });
  assert.deepEqual(terms, { surchargePerInstallmentCents: 12990, totalCents: 229900, installmentCents: 22990 });
});

test("weekly and fortnightly have their agreed default rate per installment", () => {
  assert.deepEqual(DEFAULT_PAYMENT_RATES_BPS, { monthly: 1299, weekly: 999, fortnightly: 899 });
  const weekly = calculateInstallmentTerms({ saleAmountCents: 100000, entryCents: 0, count: 10, rateBps: DEFAULT_PAYMENT_RATES_BPS.weekly });
  const fortnightly = calculateInstallmentTerms({ saleAmountCents: 100000, entryCents: 0, count: 10, rateBps: DEFAULT_PAYMENT_RATES_BPS.fortnightly });
  assert.equal(weekly.installmentCents, 19990);
  assert.equal(fortnightly.installmentCents, 18990);
});

test("the entry reduces principal but the fee remains based on the full sale amount", () => {
  const terms = calculateInstallmentTerms({ saleAmountCents: 100000, entryCents: 20000, count: 10, rateBps: 1299 });
  assert.deepEqual(terms, { surchargePerInstallmentCents: 12990, totalCents: 209900, installmentCents: 20990 });
});

test("installments preserve cents and clamp month-end due dates", () => {
  const rows = buildDemoInstallments({ totalCents: 10001, count: 3, firstDueOn: "2026-01-31" });
  assert.deepEqual(rows.map((row) => row.amountCents), [3334, 3334, 3333]);
  assert.deepEqual(rows.map((row) => row.dueOn), ["2026-01-31", "2026-02-28", "2026-03-31"]);
});

test("weekly and fortnightly schedules use exact 7 and 15 day intervals", () => {
  const weekly = buildDemoInstallments({ totalCents: 3000, count: 3, firstDueOn: "2026-01-31", paymentFrequency: "weekly" });
  const fortnightly = buildDemoInstallments({ totalCents: 3000, count: 3, firstDueOn: "2026-01-31", paymentFrequency: "fortnightly" });
  assert.deepEqual(weekly.map((row) => row.dueOn), ["2026-01-31", "2026-02-07", "2026-02-14"]);
  assert.deepEqual(fortnightly.map((row) => row.dueOn), ["2026-01-31", "2026-02-15", "2026-03-02"]);
});

test("only valid, pending applications can be decided", () => {
  assert.throws(() => approveDemoApplication({ ...pending, proposedEntryCents: 185000 }, { addonRateBps: 500, validUntil: "2026-11-30" }));
  assert.throws(() => rejectDemoApplication(pending, "needs_information", " "));
  const rejected = rejectDemoApplication(pending, "rejected", "Renda insuficiente");
  assert.equal(rejected.status, "rejected");
  assert.throws(() => approveDemoApplication(rejected, { addonRateBps: 500, validUntil: "2026-11-30" }));
});

test("store completes an unexpired approval and receives its schedule", () => {
  const approved = approveDemoApplication(pending, { addonRateBps: 500, validUntil: "2026-11-30" }, "2026-11-01");
  const completed = completeDemoSale(approved, "2026-11-10", "2026-11-01");
  assert.equal(completed.status, "sale_completed");
  assert.equal(completed.installments.reduce((sum, row) => sum + row.amountCents, 0), 196250);
  assert.throws(() => completeDemoSale(pending, "2026-11-10", "2026-10-31"));
  assert.throws(() => completeDemoSale(approved, "2026-11-10", "2026-12-01"));
});

test("store registers HTTPS boletos and payment updates are idempotent", () => {
  const approved = approveDemoApplication(pending, { addonRateBps: 500, validUntil: "2026-11-30" }, "2026-11-01");
  const completed = completeDemoSale(approved, "2026-11-10", "2026-11-01");
  const issued = registerDemoBoleto(completed, 1, "https://bank.example.test/boleto/1", "00190.00009 01234.567890 12345.678901 1 00000003150000");
  assert.equal(issued.installments[0].status, "issued");
  assert.equal(issued.installments[0].boletoUrl, "https://bank.example.test/boleto/1");
  assert.throws(() => registerDemoBoleto(completed, 1, "http://bank.example.test/boleto/1", ""));
  const paid = markDemoInstallmentPaid(issued, 1);
  assert.equal(paid.installments[0].status, "paid");
  assert.equal(markDemoInstallmentPaid(paid, 1), paid);
});

test("store resubmits requested information back to the operator queue", () => {
  const needsInfo = rejectDemoApplication(pending, "needs_information", "Enviar extrato atualizado");
  const resubmitted = provideDemoInformation(needsInfo);
  assert.equal(resubmitted.status, "submitted");
  assert.equal(resubmitted.decisionReason, undefined);
  assert.throws(() => provideDemoInformation(pending));
});
