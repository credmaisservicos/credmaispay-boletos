import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { calculateSaleOutcome, parseComparisonRate, estimateSettlementDate } from "../src/app/loja/simulador/sale-comparison.mjs";

test("fees round once per sale in exact cents and the margin uses the selling price", () => {
  assert.deepEqual(calculateSaleOutcome({ saleCents: 10001, feeBps: 250, fixedFeeCents: 79, costCents: 7000 }), {
    feeCents: 329, netCents: 9672, contributionCents: 2672, marginBps: 2672,
  });
  assert.deepEqual(calculateSaleOutcome({ saleCents: 5, feeBps: 1000, fixedFeeCents: 0, costCents: 3 }), {
    feeCents: 1, netCents: 4, contributionCents: 1, marginBps: 2000,
  });
  assert.deepEqual(calculateSaleOutcome({ saleCents: 2000, feeBps: 500, fixedFeeCents: 0, costCents: 2001 }), {
    feeCents: 100, netCents: 1900, contributionCents: -101, marginBps: -505,
  });
});

test("missing fee terms stay unknown while zero fees and zero cost are valid", () => {
  assert.equal(calculateSaleOutcome({ saleCents: 2000, feeBps: null, fixedFeeCents: 0, costCents: 500 }), null);
  assert.equal(calculateSaleOutcome({ saleCents: 2000, feeBps: 0, fixedFeeCents: null, costCents: 500 }), null);
  assert.deepEqual(calculateSaleOutcome({ saleCents: 2000, feeBps: 0, fixedFeeCents: 0, costCents: null }), {
    feeCents: 0, netCents: 2000, contributionCents: null, marginBps: null,
  });
  assert.deepEqual(calculateSaleOutcome({ saleCents: 2000, feeBps: 0, fixedFeeCents: 0, costCents: 0 }), {
    feeCents: 0, netCents: 2000, contributionCents: 2000, marginBps: 10000,
  });
  assert.equal(calculateSaleOutcome({ saleCents: 0, feeBps: 0, fixedFeeCents: 0, costCents: 0 }), null);
});

test("entered percentage turns into basis points without accepting imprecise or invented values", () => {
  assert.equal(parseComparisonRate("2,55"), 255);
  assert.equal(parseComparisonRate(" 0.5 "), 50);
  assert.equal(parseComparisonRate("0"), 0);
  assert.equal(parseComparisonRate("100,00"), 10000);
  for (const invalid of ["", "2,555", "100,01", "-1", "3,5 + taxa", "1e2"]) assert.equal(parseComparisonRate(invalid), null);
});

test("a settlement date requires an explicit calendar anchor and an exact number of days", () => {
  assert.equal(estimateSettlementDate("2026-11-27", 0), "2026-11-27");
  assert.equal(estimateSettlementDate("2026-11-27", 3), "2026-11-30");
  assert.equal(estimateSettlementDate("2028-02-28", 2), "2028-03-01");
  for (const [day, days] of [["", 2], ["2026-02-30", 2], ["2026-11-27", null], ["2026-11-27", -1], ["2026-11-27", 1.5]]) {
    assert.equal(estimateSettlementDate(day, days), null);
  }
});

test("the existing proposal receives its explicit simulation terms without the private comparison inputs", () => {
  const source = readFileSync(new URL("../src/app/loja/simulador/simulator.tsx", import.meta.url), "utf8");
  assert.match(source, /<StoreSaleComparison[\s\S]*?commissionRateBps=\{commissionRateBps\}[\s\S]*?\/>/);
  const prefill = source.match(/const prefill =[^\n]+/)?.[0];
  assert.ok(prefill);
  for (const field of ["valor", "entrada", "parcelas", "frequencia", "origem"]) assert.ok(prefill.includes(field));
  assert.doesNotMatch(prefill, /cost|fee|settle|margin|tarifa/i);
});
