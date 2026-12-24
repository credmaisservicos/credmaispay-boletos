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
  const days = view.dueDays([{ due_on: "2026-11-13", installment_count: 2, amount_cents: 1250 }, { due_on: "2026-11-20", installment_count: 1, amount_cents: 99 }], "2026-11-12", 3);
  assert.deepEqual(days, [{ key: "2026-11-12", count: 0, cents: 0 }, { key: "2026-11-13", count: 2, cents: 1250 }, { key: "2026-11-14", count: 0, cents: 0 }]);
});

test("days between works across months", () => {
  assert.equal(view.daysBetween("2026-10-30", "2026-11-02"), 3);
});

test("forecasts cover inclusive calendar days, including month, year and leap day boundaries", () => {
  const period = view.forecastWindow("2026-12-28", 7);
  assert.equal(period.to, "2027-01-03");
  assert.equal(view.forecastWindow("2028-02-01", 30).to, "2028-03-01");
  const first = { due_on: period.from, installment_count: "2", amount_cents: "1070" };
  const last = { due_on: period.to, installment_count: 1, amount_cents: 230 };
  const series = view.forecastSeries({ data: [last, first] }, period);
  assert.equal(series.daily.length, 7);
  assert.equal(series.daily[1].cents, 0);
  assert.equal(series.daily[6].cents, 230);
  assert.equal(series.cents, 1300);
  assert.equal(series.count, 3);
  assert.equal(view.forecastSeries({ data: [] }, period).cents, 0);
  for (const data of [null, [first, first], [{ ...first, amount_cents: null }], [{ ...first, due_on: "2027-01-04" }]]) {
    assert.equal(view.forecastSeries({ data }, period), null);
  }
});
