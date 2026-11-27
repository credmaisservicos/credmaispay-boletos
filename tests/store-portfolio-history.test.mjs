import assert from "node:assert/strict";
import test from "node:test";
import * as zod from "zod";
import { loadTs } from "./_ts-module.mjs";

const { loadPortfolioHistory } = loadTs("src/lib/store/portfolio-history.ts", { zod });
const current = { open_cents: 10000, overdue_cents: 5000, late_customers: 1 };
const recorded = { month: "2026-11-01", captured_at: "2026-11-13T15:30:00Z", open_cents: 25000, overdue_cents: 10000, late_customers: 2 };
const gaps = Array.from({ length: 11 }, (_, index) => ({ month: new Date(Date.UTC(2026, 9 - index, 1)).toISOString().slice(0, 10),
  captured_at: null, open_cents: null, overdue_cents: null, late_customers: null }));
const known = { current, months: [recorded, ...gaps] };

const client = (data) => ({ rpc: async (name, args) => {
  assert.equal(name, "store_portfolio_history");
  assert.equal(args, undefined);
  return { data, error: null };
} });

test("history uses current amounts and preserves the earlier capture and missing evidence", async () => {
  assert.deepEqual(await loadPortfolioHistory(client(known)), known);
  assert.equal(await loadPortfolioHistory(client({ current, months: [recorded, ...gaps].slice(0, 10) })), null);
  assert.equal(await loadPortfolioHistory(client({ current, months: [recorded, { ...gaps[0], overdue_cents: 0 }, ...gaps.slice(1)] })), null);
  assert.equal(await loadPortfolioHistory(client({ current, months: [recorded, ...gaps.slice(0, 10), gaps[0]] })), null);
});
