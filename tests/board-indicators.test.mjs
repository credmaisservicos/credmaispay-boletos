import assert from "node:assert/strict";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";

const { isFirstPaymentDefault, fpdBy, agingBuckets, creditSla } = loadTs("src/lib/operator/board-indicators.ts");
const today = "2026-12-17";
const first = (over) => ({ sale_id: "s", store_id: "a", due_on: "2026-10-01", status: "paid", paid_at: "2026-10-05T12:00:00Z", amount_cents: 10_000, ...over });

test("FPD counts only matured first installments not paid within the grace period", () => {
  assert.equal(isFirstPaymentDefault(first({}), today), false, "paid on time");
  assert.equal(isFirstPaymentDefault(first({ paid_at: "2026-11-15T10:00:00Z" }), today), true, "paid after 30 days");
  assert.equal(isFirstPaymentDefault(first({ status: "overdue", paid_at: null }), today), true, "still open");
  assert.equal(isFirstPaymentDefault(first({ due_on: "2026-12-01", status: "overdue", paid_at: null }), today), null, "not matured yet");
  assert.equal(isFirstPaymentDefault(first({ status: "cancelled", paid_at: null }), today), null, "cancelled");
});

test("FPD by store keeps the base and the rate", () => {
  const rows = fpdBy([first({}), first({ status: "overdue", paid_at: null }), first({ store_id: "b" })], today, (item) => item.store_id);
  assert.deepEqual(rows.find((row) => row.key === "a"), { key: "a", total: 2, defaults: 1, rate: 0.5 });
  assert.deepEqual(rows.find((row) => row.key === "b"), { key: "b", total: 1, defaults: 0, rate: 0 });
});

test("aging buckets split open overdue installments by days late in integer cents", () => {
  const rows = agingBuckets([{ due_on: "2026-12-10", amount_cents: 100 }, { due_on: "2026-11-17", amount_cents: 250 }, { due_on: "2026-08-01", amount_cents: 999 }, { due_on: "2026-12-17", amount_cents: 5 }], today);
  assert.deepEqual(rows.map((row) => [row.key, row.count, row.cents]), [["1-15", 1, 100], ["16-30", 1, 250], ["31-60", 0, 0], ["61-90", 0, 0], ["90+", 1, 999]]);
});

test("credit SLA uses the first decision after submission", () => {
  const sla = creditSla(
    [{ id: "x", submitted_at: "2026-12-17T10:00:00Z" }, { id: "y", submitted_at: "2026-12-17T10:00:00Z" }, { id: "z", submitted_at: null }],
    [{ application_id: "x", created_at: "2026-12-17T11:00:00Z" }, { application_id: "x", created_at: "2026-12-17T15:00:00Z" }, { application_id: "y", created_at: "2026-12-17T14:00:00Z" }],
  );
  assert.deepEqual(sla, { decided: 2, withinTarget: 1, rate: 0.5, medianMinutes: 60 });
  assert.equal(creditSla([], []).rate, null);
});
