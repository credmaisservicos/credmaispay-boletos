import assert from "node:assert/strict";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";

const permissions = loadTs("src/lib/operator/permissions.ts");
const receivables = loadTs("src/lib/operator/receivables.ts");

const route = (operatorRole, calls, options = {}) => loadTs("src/app/operador/financeiro/recebimentos/exportar/route.ts", {
  "@/lib/auth/access": { getAccessContext: async () => ({ membership: { role: "operator", operator_role: operatorRole, active: true }, client: { rpc: async (name, args) => { calls.push([name, args]); return { data: { total: options.total ?? 1, rows: [{ id: "i1", store_id: "s1", sale_id: "v1", installment_number: 2, due_on: "2026-12-25", period_day: "2026-12-28", amount_cents: 13743, status: "scheduled", kind: "installment" }] } }; } } }) },
  "@/lib/csv": { auditedCsvResponse: async (_client, _request, scope, filename, header, rows) => new Response(JSON.stringify({ scope, filename, header, rows })), csvDay: (day) => day.split("-").reverse().join("/"), csvMoney: (cents) => (cents / 100).toFixed(2).replace(".", ",") },
  "@/lib/operator/permissions": permissions,
  "@/lib/operator/receivables": receivables,
  "@/lib/queries/billing": { loadSaleContextResult: async () => ({ contexts: new Map([["v1", { customerName: "Rafael", protocol: "CMP-1", installmentCount: 10 }]]), error: options.error }) },
  "@/lib/queries/operator-stores": { loadOperatorStoreOptions: async () => ({ data: [{ id: "s1", name: "Loja Um" }] }) },
  "@/lib/store/active-unit.mjs": { parseUnitId: (value) => value === "s1" ? value : null },
  "@/lib/ui/labels": { todayInBrazil: () => "2026-12-30" },
});

test("receivables export is finance-only and reads nothing for other operators", async () => {
  const calls = [];
  const { GET } = route("analyst", calls);
  assert.equal((await GET(new Request("https://app.example.invalid/operador/financeiro/recebimentos/exportar"))).status, 403);
  assert.deepEqual(calls, []);
});

test("receivables export follows the chosen view and store", async () => {
  const calls = [];
  const { GET } = route("finance", calls);
  const body = await (await GET(new Request("https://app.example.invalid/operador/financeiro/recebimentos/exportar?ver=atrasados&loja=s1&de=2026-12-28&ate=2026-12-28&q=Rafael"))).json();
  assert.equal(calls[0][1].p_filter, "recebimentos:atrasados");
  assert.equal(calls[0][1].p_from, "2026-12-28");
  assert.equal(calls[0][1].p_to, "2026-12-28");
  assert.equal(calls[0][1].p_query, "Rafael");
  assert.equal(body.header[5], "Vencimento útil");
  assert.equal(calls[0][1].p_store_id, "s1");
  assert.equal(body.filename, "recebimentos-atrasados.csv");
  assert.deepEqual(body.rows[0], ["Rafael", "CMP-1", "Loja Um", "2/10", "25/12/2026", "28/12/2026", "137,43", "Em atraso"]);
});

test("receivable period accepts ISO days only and swaps an inverted range", () => {
  assert.deepEqual(receivables.receivablePeriod("2027-01-31", "2027-01-01"), { from: "2027-01-01", to: "2027-01-31" });
  assert.deepEqual(receivables.receivablePeriod("31/01/2027", "x"), { from: "", to: "" });
  assert.deepEqual(receivables.receivablePeriod("2027-01-01", null), { from: "2027-01-01", to: "" });
});

test("receivable totals add the network and each store", () => {
  const { network, byStore } = receivables.receivableTotals([
    { store_id: "a", view: "proximos", installment_count: 2, amount_cents: 1000 },
    { store_id: "b", view: "proximos", installment_count: 1, amount_cents: 500 },
    { store_id: "a", view: "atrasados", installment_count: 1, amount_cents: 300 },
    { store_id: "a", view: "outro", installment_count: 9, amount_cents: 9 },
  ]);
  assert.deepEqual(network.proximos, { count: 3, cents: 1500 });
  assert.deepEqual(network.atrasados, { count: 1, cents: 300 });
  assert.deepEqual(byStore.get("a").proximos, { count: 2, cents: 1000 });
  assert.equal(byStore.has("b"), true);
});

test("an invalid filter must never silently broaden a financial export", async () => {
  const calls = [];
  const { GET } = route("finance", calls);
  for (const query of ["loja=invalid", "loja=s1&loja=s2", "de=2026-02-31", "ate=0", "ver=todos", "q=A&q=B"]) {
    const result = await GET(new Request("https://example.invalid/exportar?" + query));
    assert.equal(result.status, 400);
  }
  assert.deepEqual(calls, []);
});

test("an incomplete or failed read cannot produce a misleading CSV", async () => {
  const request = new Request("https://example.invalid/exportar");
  assert.equal((await route("finance", [], { total: 2 }).GET(request)).status, 409);
  assert.equal((await route("finance", [], { error: "unavailable" }).GET(request)).status, 500);
});
