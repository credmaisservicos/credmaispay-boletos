import test from "node:test";
import assert from "node:assert/strict";
import { loadTsTree } from "./_ts-module.mjs";

const fixtures = {
  stores: [{ id: "s", name: "Loja Norte" }],
  holidays: [{ day: "2026-12-25" }],
  installments: [
    { store_id: "s", id: "1", due_on: "2026-12-25", amount_cents: 2000, status: "scheduled" },
    { store_id: "s", id: "2", due_on: "2026-12-01", amount_cents: 10000, status: "paid", paid_amount_cents: 10300, paid_at: "2026-12-27T01:00:00Z" },
    { store_id: "s", id: "3", due_on: "2026-12-01", amount_cents: 5000, status: "cancelled", agreement_id: "a" },
  ],
  agreements: [{ id: "a", store_id: "s", status: "active", sale_id: "v" }],
  agreement_installments: [{ id: "4", agreement_id: "a", number: 1, store_id: "s", due_on: "2026-12-15", amount_cents: 5000, status: "paid", paid_at: "2026-12-26T15:00:00Z" }],
};
const { billingAndPayoutsRpc } = loadTsTree("src/lib/preview/rpc/billing-and-payouts.ts", { "@/lib/preview/fixtures": { PREVIEW_TABLES: fixtures } });
const run = (name, params) => billingAndPayoutsRpc({ name, scope: null, args: { p_today: "2026-12-26", ...params }, inScope: () => true }).data;
test("recebimentos e extrato de acordos usam valor pago e data brasileira", () => {
  const page = run("operator_billing_installment_page", { p_filter: "recebimentos:pagos", p_query: "Norte", p_from: "2026-12-26", p_to: "2026-12-26" });
  assert.equal(page.total, 2);
  assert.equal(page.rows.reduce((n, r) => n + r.amount_cents, 0), 15300);
  assert.equal(page.summary[0].amount_cents, 15300);
  assert.equal(page.rows.find((r) => r.kind === "agreement").sale_id, "v");
  assert.equal(run("operator_billing_installment_page", { p_filter: "recebimentos:pagos", p_query: "Sul" }).total, 0);
});
test("feriado seguido de fim de semana preserva o próximo dia útil no calendário", () => {
  assert.equal(run("operator_billing_installment_page", { p_filter: "recebimentos:atrasados" }).total, 0);
  assert.deepEqual(run("operator_receivable_calendar", { p_from: "2026-12-26", p_to: "2026-12-28" }),
    [{ due_on: "2026-12-28", installment_count: 1, amount_cents: 2000 }]);
});
