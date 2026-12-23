import assert from "node:assert/strict";
import test from "node:test";
import * as jsxRuntime from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import * as documentRef from "../src/lib/security/document-ref.mjs";
import { loadTs, loadTsTree } from "./_ts-module.mjs";

const today = "2026-11-27";
const store = "2329227f-3ae5-49db-9e0b-e19416fc9897";
const filters = loadTs("src/lib/store/list-filters.ts");
const sales = loadTs("src/lib/queries/sales.ts", {
  "@/lib/security/document-ref.mjs": documentRef,
  "@/lib/store/list-filters": filters,
});
const csv = loadTs("src/lib/csv.ts");
const csvBatches = loadTs("src/lib/csv-batches.ts", { "@/lib/csv": csv });
const permissions = loadTs("src/lib/operator/permissions.ts");
const sale = (number) => ({
  id: `ba065f97-80e7-4fcb-9005-${String(number).padStart(12, "0")}`,
  store_id: store, application_id: "e3bdd148-ee91-4c83-b1a3-254974342274", status: "active", sale_amount_cents: 5000,
  entry_cents: 0, installment_count: 2, total_installments_cents: 5000, entry_status: "not_required", created_at: "2026-11-26T18:31:07.915214+00:00",
  customerName: " =1+2", protocol: `QA-${number}`, storeName: "Loja de teste", paidCount: 1, overdueCount: 1, openCents: 2500,
});

test("sales page passes a sealed search and filters to the database and reports the full count", async () => {
  const rows = [sale(5201)];
  const calls = [];
  const client = { rpc: async (name, args) => { calls.push([name, args]); return { data: { rows, total: 5201 }, error: null }; } };
  const result = await sales.loadSales(client, { loja: store, filtro: "active", de: "2026-11-01", ate: "2026-02-31", q: "Ignorar", ref: documentRef.sealDocument("12345"), pagina: "3" }, today);
  assert.deepEqual(result, { rows, total: 5201, error: null, page: 3 });
  assert.deepEqual(calls, [["operator_sales_page", {
    p_today: today, p_store_id: store, p_status: "active", p_from: "2026-11-01", p_until: null, p_query: "12345", p_page: 3,
  }]]);
});

test("preview uses fictitious rows for the operator and keeps the document out of its projection", () => {
  const source = sale(123);
  const { previewRpc } = loadTsTree("src/lib/preview/rpc.ts", {
    "@/lib/preview/fixtures": { PREVIEW_TABLES: {
      sales: [source],
      applications: [{ id: source.application_id, customer_id: "customer", protocol: "QA-123" }],
      customers: [{ id: "customer", store_id: store, full_name: "Cliente QA", cpf: "00000012300" }],
      stores: [{ id: store, name: "Loja QA" }],
      installments: [
        { sale_id: source.id, store_id: store, status: "scheduled", amount_cents: 100, due_on: "2026-11-26" },
        { sale_id: source.id, store_id: store, status: "paid", amount_cents: 200, due_on: "2026-11-25" },
      ],
    } },
  });
  const args = { p_store_id: store, p_today: today, p_query: "00000012300", p_until: "2026-11-26" };
  assert.equal(previewRpc("operator_sales_page", args, store), null);
  const { data } = previewRpc("operator_sales_page", args, null);
  assert.equal(data.total, 1);
  assert.equal(data.rows[0].customerName, "Cliente QA");
  assert.equal(data.rows[0].openCents, 100);
  assert.equal(data.rows[0].paidCount, 1);
  assert.equal(data.rows[0].overdueCount, 1);
  assert.doesNotMatch(JSON.stringify(data), /00000012300/);
  const seriesArgs = { p_months: 2, p_store_id: store };
  const { data: fullSeries } = previewRpc("operator_monthly_series", seriesArgs, null);
  assert.deepEqual(previewRpc("operator_sales_monthly_totals", seriesArgs, null)?.data,
    fullSeries.map(({ month, sold_cents }) => ({ month, sold_cents })));
  assert.equal(previewRpc("operator_sales_monthly_totals", seriesArgs, store), null);
});

function exportRoute({ failAt = -1, auditError, extraFilter = "" } = {}) {
  const rows = Array.from({ length: 5201 }, (_, index) => sale(5201 - index));
  const calls = [];
  const audits = [];
  const client = { rpc: async (name, args) => {
    if (name === "record_data_export") {
      audits.push(args);
      return auditError ? { error: auditError } : { data: true, error: null };
    }
    assert.equal(name, "operator_sales_page");
    calls.push(args);
    assert.equal(args.p_export, true);
    if (calls.length === failAt) return { data: null, error: { message: "offline" } };
    const index = args.p_after_id ? rows.findIndex(row => row.id === args.p_after_id) + 1 : 0;
    if (index) assert.equal(args.p_after_created_at, rows[index - 1].created_at);
    return { data: { rows: rows.slice(index, index + 500), total: null }, error: null };
  } };
  const { GET } = loadTs("src/app/operador/vendas/exportar/route.ts", {
    "@/lib/auth/access": { getAccessContext: async () => ({ client, membership: { active: true, role: "operator", operator_role: "finance" } }) },
    "@/lib/operator/permissions": permissions,
    "@/lib/queries/sales": sales,
    "@/lib/ui/labels": { todayInBrazil: () => today },
    "@/lib/csv": csv,
    "@/lib/csv-batches": csvBatches,
  });
  const request = new Request(`https://test.invalid/operador/vendas/exportar?loja=${store}&q=teste&pagina=9&cpf_completo=1${extraFilter}`);
  return { GET: () => GET(request), rows, calls, audits };
}

test("CSV exports every batch above 5000 with one audit for the emitted row count and no CPF column", async () => {
  const fixture = exportRoute();
  const response = await fixture.GET();
  const lines = (await response.text()).split("\r\n");
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.doesNotMatch(lines[0], /CPF/);
  assert.equal(lines.length, 5202);
  assert.match(lines[1], /;' =1\+2;QA-5201;/);
  assert.match(lines.at(-1), /;QA-1;/);
  assert.deepEqual(fixture.calls.map(args => args.p_after_id ?? null), [null, ...fixture.rows.filter((_, index) => (index + 1) % 500 === 0).map(row => row.id)]);
  assert.equal(fixture.audits.length, 1);
  assert.equal(fixture.audits[0].p_row_count, 5201);
  assert.equal(fixture.audits[0].p_full_document, false);
  assert.equal(fixture.audits[0].p_operator_store, store);
  assert.doesNotMatch(JSON.stringify(fixture.audits[0]), /teste/);
});

test("a late batch or audit failure prevents a partial CSV", async () => {
  const batch = exportRoute({ failAt: 3 });
  assert.equal((await batch.GET()).status, 500);
  assert.equal(batch.audits.length, 0);
  const audit = exportRoute({ auditError: { code: "42501" } });
  assert.equal((await audit.GET()).status, 403);
  assert.equal(audit.audits.length, 1);
});

test("ambiguous store filters fail before querying or auditing a report", async () => {
  const fixture = exportRoute({ extraFilter: "&loja=7f9c5e9f-7e5c-40ee-a3f0-ffafe8ceb793" });
  assert.equal((await fixture.GET()).status, 400);
  assert.equal(fixture.calls.length, 0);
  assert.equal(fixture.audits.length, 0);
});

test("sales preview keeps finance contact and opaque links without reading or reflecting the full CPF", async () => {
  const cpf = "00000012300";
  const phone = "11900012345";
  const customerId = "d0db7e15-bee4-4a89-b341-0e1d0206744b";
  const row = sale(123);
  let role = "finance";
  let financeReads = 0;
  const seriesCalls = [];
  const silent = () => null;
  const { default: Page } = loadTs("src/app/operador/vendas/page.tsx", {
    "react/jsx-runtime": jsxRuntime, "next/link": { default: "a" },
    "lucide-react": { Download: silent, MessageCircle: silent, Phone: silent },
    "@/lib/security/document-ref.mjs": { ...documentRef, cpfHref: () => {
      assert.equal(role, "analyst");
      return "/operador/cpf/r/sealed-credit-only";
    } },
    "@/components/search-form": { SearchForm: ({ children }) => jsxRuntime.jsx("form", { children }) },
    "@/components/ui/list-toolbar": loadTs("src/components/ui/list-toolbar.tsx", {
      "react/jsx-runtime": jsxRuntime, "next/link": { default: ({ href, children, ...rest }) => jsxRuntime.jsx("a", { href, ...rest, children }) },
      "lucide-react": { Search: silent, SlidersHorizontal: silent, X: silent },
      "@/components/search-form": { SearchForm: ({ children }) => jsxRuntime.jsx("form", { children }) },
      "./auto-submit-select": { AutoSubmitSelect: ({ children, ...rest }) => jsxRuntime.jsx("select", { ...rest, children }) },
    }),
    "@/components/charts": { LineChart: silent }, "@/components/ui": { ErrorNote: silent },
    "@/components/list-pagination": { ListPagination: silent },
    "@/components/action-menu": { ActionMenu: ({ children }) => children },
    "@/components/ui/data-table": loadTs("src/components/ui/data-table.tsx", { "react/jsx-runtime": jsxRuntime }),
    "@/lib/operator/context": { requireOperator: async () => ({ membership: { operator_role: role }, client: {
      rpc: async (name, args) => {
        if (name === "operator_sales_monthly_totals") {
          seriesCalls.push(args);
          return { data: [], error: null };
        }
        assert.equal(name, "operator_finance_customer");
        assert.equal(role, "finance");
        assert.deepEqual(args, { p_customer_id: customerId });
        financeReads++;
        return { data: { cpf: "***.***.***-00", phone }, error: null };
      },
      from: (name) => {
        if (name === "customers") assert.equal(role, "analyst", "finance must not read raw customers");
        const data = name === "applications" ? { customer_id: customerId } : { cpf, phone };
        return { select() { return this; }, eq() { return this; }, order() { return this; }, limit: () => ({ data: [] }), maybeSingle: () => ({ data }) };
      },
    } }) },
    "@/lib/operator/permissions": permissions,
    "@/lib/queries/operator-stores": { loadOperatorStoreOptions: async () => ({ data: [] }) },
    "@/lib/operator/sales-customers-view": { telHref: phone => phone && `tel:+55${phone}`, whatsappHref: phone => phone && `https://wa.me/55${phone}` },
    "@/lib/queries/sales": { loadSales: async () => ({ rows: [row], total: 1, page: 1 }), SALES_PAGE_SIZE: 50 },
    "@/lib/ui/labels": { todayInBrazil: () => today, formatCents: String, formatCpf: String, formatDateTime: String, formatDay: String },
  });
  const render = async filters => renderToStaticMarkup(await Page({ searchParams: Promise.resolve({ ...filters, ver: row.id }) }));
  for (const filters of [{ ref: documentRef.sealDocument(cpf) }, { q: cpf }]) {
    const finance = await render(filters);
    assert.doesNotMatch(finance, new RegExp(cpf));
    assert.match(finance, /Cliente ou protocolo/);
    assert.match(finance, /CPF \*\*\*\.\*\*\*\.\*\*\*-00/);
    assert.ok(finance.includes(`/operador/cpf/r/${customerId}`));
    assert.ok(finance.includes(`tel:+55${phone}`));
    assert.ok(finance.includes(`https://wa.me/55${phone}`));
    assert.match(finance, /Exportar CSV/);
  }
  const byName = await render({ q: "Cliente QA", ref: "invalido" });
  assert.match(byName, /value="Cliente QA"/);
  assert.match(byName, /exportar\?q=Cliente\+QA/);
  assert.doesNotMatch(byName, /ref=invalido/);
  assert.equal(financeReads, 3);
  role = "analyst";
  const analyst = await render({ ref: documentRef.sealDocument(cpf), loja: store });
  assert.match(analyst, /Cliente, CPF ou protocolo/);
  assert.match(analyst, new RegExp(`CPF ${cpf}`));
  assert.ok(analyst.includes("/operador/cpf/r/sealed-credit-only"));
  assert.doesNotMatch(analyst, /Exportar CSV/);
  assert.deepEqual(seriesCalls, [
    { p_months: 12, p_store_id: null },
    { p_months: 12, p_store_id: null },
    { p_months: 12, p_store_id: null },
    { p_months: 12, p_store_id: store },
  ]);
});
