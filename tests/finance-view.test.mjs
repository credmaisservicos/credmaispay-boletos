import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

const js = ts.transpileModule(readFileSync(new URL("../src/lib/operator/finance-view.ts", import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const module = { exports: {} };
new Function("module", "exports", js)(module, module.exports);
const view = module.exports;

test("months shift across year boundaries", () => {
  assert.equal(view.shiftMonth("2026-01", -1), "2025-12");
  assert.equal(view.shiftMonth("2026-12", 1), "2027-01");
  assert.equal(view.shiftMonth("2026-03", 0), "2026-03");
});

test("variation compares with the previous month and never divides by zero", () => {
  assert.equal(view.variationPercent(150, 100), 50);
  assert.equal(view.variationPercent(50, 100), -50);
  assert.equal(view.variationPercent(10, 0), null);
});

test("closing result is received minus advances plus fees, in cents", () => {
  assert.equal(view.closingResultCents({ installments_cents: 10_000, entries_cents: 2_000, agreements_cents: 500, payouts_generated_cents: 7_000, fees_cents: 300 }), 5_800);
  assert.equal(view.closingResultCents({ installments_cents: "100", entries_cents: 0, agreements_cents: 0, payouts_generated_cents: 400, fees_cents: 0 }), -300);
  assert.equal(view.closingReceivedCents({ installments_cents: 5000, entries_cents: 0, agreements_cents: 0, asaas_refunds_cents: 6250 }), -1250);
  assert.equal(view.closingResultCents({ installments_cents: 5000, entries_cents: 0, agreements_cents: 0, asaas_refunds_cents: 6250, payouts_generated_cents: 250, fees_cents: 100 }), -1400);
});

test("collection reason follows the queue priority", () => {
  const base = { broken_promise: false, promised_on: null, last_contact_at: null };
  assert.equal(view.collectionReason({ ...base, broken_promise: true, promised_on: "2026-11-10" }, "2026-11-12"), "quebrada");
  assert.equal(view.collectionReason({ ...base, promised_on: "2026-11-12", last_contact_at: "2026-11-01T10:00:00Z" }, "2026-11-12"), "hoje");
  assert.equal(view.collectionReason(base, "2026-11-12"), "nunca");
  assert.equal(view.collectionReason({ ...base, last_contact_at: "2026-11-01T10:00:00Z" }, "2026-11-12"), "antes");
  assert.equal(view.isCollectionReason("quebrada"), true);
  assert.equal(view.isCollectionReason("toString"), false);
});

test("reconciliation age groups items by waiting time", () => {
  const now = Date.parse("2026-11-12T12:00:00Z");
  assert.equal(view.reconciliationAge("2026-11-12T08:00:00Z", now), "recente");
  assert.equal(view.reconciliationAge("2026-11-07T12:00:00Z", now), "semana");
  assert.equal(view.reconciliationAge("2026-10-01T12:00:00Z", now), "antigo");
  assert.equal(view.reconciliationAge(null, now), "antigo");
});

test("due days sum cents per day and keep empty days at zero", () => {
  const days = view.dueDays([{ due_on: "2026-11-13", amount_cents: 1000 }, { due_on: "2026-11-13", amount_cents: 250 }, { due_on: "2026-11-20", amount_cents: 99 }], "2026-11-12", 3);
  assert.deepEqual(days, [{ key: "2026-11-12", count: 0, cents: 0 }, { key: "2026-11-13", count: 2, cents: 1250 }, { key: "2026-11-14", count: 0, cents: 0 }]);
});

test("days between works across months", () => {
  assert.equal(view.daysBetween("2026-10-30", "2026-11-02"), 3);
});
