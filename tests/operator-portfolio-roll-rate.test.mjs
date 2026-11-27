import assert from "node:assert/strict";
import test from "node:test";
import * as zod from "zod";
import { loadTs } from "./_ts-module.mjs";

const roll = loadTs("src/lib/operator/portfolio-roll-rate.ts", { zod });
const months = Array.from({ length: 11 }, (_, offset) => ({
  previous_month: new Date(Date.UTC(2026, 9 - offset, 1)).toISOString().slice(0, 10),
  next_month: new Date(Date.UTC(2026, 10 - offset, 1)).toISOString().slice(0, 10), unit_count: 0, transitions: [],
}));
const transitions = [
  { source_bucket: 1, destination_bucket: 2, item_count: 2, opening_cents: 7500 },
  { source_bucket: 1, destination_bucket: 6, item_count: 3, opening_cents: 8500 },
  { source_bucket: 2, destination_bucket: 3, item_count: 2, opening_cents: 6000 },
];

test("roll rates are divided only by the observed origin bucket", () => {
  assert.deepEqual(roll.rollRateRows(transitions).map(row => row.share), [0.4, 0.6, 1]);
});

test("unit and segment go to the same report and a missing monthly pair is not a zero transition", async () => {
  const response = { months: [{ ...months[0], transitions, unit_count: 2 }, ...months.slice(1)] };
  const client = data => ({ rpc: async (name, args) => {
    assert.equal(name, "operator_portfolio_roll_rate");
    assert.deepEqual(args, { p_store_id: "qa-store", p_segment: "otica" });
    return { data };
  } });
  const filters = { store: "qa-store", segment: "otica", valid: true };
  assert.deepEqual(await roll.loadRollRate(client(response), filters), response);
  assert.equal(await roll.loadRollRate(client({ months: [{ ...months[0], transitions }, ...months.slice(1)] }), filters), null);
  assert.equal(await roll.loadRollRate(null, { ...filters, valid: false }), null);
});
