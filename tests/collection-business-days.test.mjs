import assert from "node:assert/strict";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";

const { effectiveDueOn, lateChargesCents, readCollectionPolicy } = loadTs("src/lib/billing/late-charges.ts");
const policy = readCollectionPolicy({ late_fee_bps: 200, late_interest_monthly_bps: 100, holidays: ["2026-12-07", "2026-12-25"] });

test("holiday and weekend defer penalties until after the next business day", () => {
  assert.equal(lateChargesCents(100000, "2026-12-05", "2026-12-08", policy), 0);
  assert.equal(lateChargesCents(100000, "2026-12-05", "2026-12-09", policy), 2033);
  assert.equal(lateChargesCents(100000, "2026-12-25", "2026-12-28", policy), 0);
  assert.equal(lateChargesCents(100000, "2026-12-03", "2026-12-04", policy), 2033);
  assert.equal(effectiveDueOn("2026-12-25", policy), "2026-12-28");
});
