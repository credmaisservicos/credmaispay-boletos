import assert from "node:assert/strict";
import test from "node:test";
import * as jsx from "react/jsx-runtime";
import { z } from "zod";
import * as documentRef from "../src/lib/security/document-ref.mjs";
import { loadTs } from "./_ts-module.mjs";

const overdue = loadTs("src/lib/queries/store-overdue.ts", {
  zod: { z },
  "@/lib/security/document-ref.mjs": documentRef,
  "@/lib/ui/money": loadTs("src/lib/ui/money.ts"),
});
const customer = {
  id: "00f532c9-e13b-4843-9a48-ad141c4cb87c", full_name: "Cliente QA", cpf: "19100000146", phone: "11900000000", neighborhood: "QA",
  oldest_due_on: "2026-11-06", overdue_days: 20, overdue_count: 2, overdue_cents: 123456,
};
const label = { formatCents: String, formatDay: String, todayInBrazil: () => "2026-11-26" };
const filters = { q: "Cliente QA", dias: "20", valor: "1.234,56" };

test("one filter contract preserves exact cents and seals a full CPF throughout navigation", () => {
  assert.equal(overdue.readStoreOverdueFilters(filters).minCents, 123456);
  const query = documentRef.sealQuery("/loja/cobrancas", new URLSearchParams({ ...filters, q: "191.000.001-46" }));
  const parsed = overdue.readStoreOverdueFilters(Object.fromEntries(new URLSearchParams(query)));
  assert.equal(parsed.valid, true);
  assert.equal(parsed.term, customer.cpf);
  assert.equal(parsed.query.has("q"), false);
  assert.equal(parsed.query.get("dias"), "20");
  assert.equal(overdue.readStoreOverdueFilters({ ref: "invalid" }).valid, false);
  assert.equal(overdue.readStoreOverdueFilters({ dias: ["30"] }).valid, false);
  assert.equal(overdue.readStoreOverdueFilters({ dias: "0" }).valid, false);
  assert.equal(overdue.readStoreOverdueFilters({ valor: "1,006" }).valid, false);
});

function setup({ permissions = true, matched = 1, databaseError = null, audit = true } = {}) {
  const calls = [];
  const client = { rpc: async (name, args) => {
    calls.push([name, args]);
    if (name === "store_billing_block") return { data: false };
    if (name === "record_data_export") return { data: audit };
    return { data: { page: args.p_export ? 1 : 2, rows: [customer], count: args.p_export ? matched : 35 }, error: databaseError };
  } };
  const membership = { active: true, store_id: "unit-qa", role: "store_staff" };
  const common = {
    "@/lib/store/permissions": { storeCan: (_member, capability) => capability === "financeiro_ler" || permissions },
    "@/lib/ui/labels": label,
    "@/lib/queries/store-overdue": overdue,
  };
  const { GET } = loadTs("src/app/loja/cobrancas/exportar/route.ts", {
    ...common,
    "@/lib/auth/access": { getAccessContext: async () => ({ client, membership }) },
    "@/lib/csv": loadTs("src/lib/csv.ts"),
  });
  const { default: page } = loadTs("src/app/loja/cobrancas/page.tsx", {
    ...common,
    "react/jsx-runtime": jsx,
    "next/link": { __esModule: true, default: "Link" },
    "@/components/ui": { ErrorNote: "ErrorNote" },
    "@/components/search-form": { SearchForm: "SearchForm" },
    "@/components/list-pagination": { ListPagination: "ListPagination" },
    "@/components/store/store-crumb": { StoreCrumb: "StoreCrumb" },
    "@/lib/store/context": { requireStoreCan: async () => ({ client, membership, storeName: "Loja QA" }) },
    "@/lib/store/list-filters": loadTs("src/lib/store/list-filters.ts"),
    "@/lib/ui/masks": loadTs("src/lib/ui/masks.ts"),
    "lucide-react": { Download: "Download", MessageCircle: "MessageCircle", Phone: "Phone" },
  });
  return { calls, page, export: (query = filters) => GET(new Request(`https://loja.example.invalid/loja/cobrancas/exportar?${new URLSearchParams(query)}`)) };
}

function find(node, type) {
  if (!node) return [];
  if (Array.isArray(node)) return node.flatMap(child => find(child, type));
  return [...(node.type === type ? [node.props] : []), ...find(node.props?.children, type)];
}

test("the page and complete audited CSV use the same scoped filters", async () => {
  const app = setup();
  const tree = await app.page({ searchParams: Promise.resolve({ ...filters, pagina: "2" }) });
  const [request] = app.calls;
  assert.deepEqual(request, ["store_overdue_customers", { p_query: "Cliente QA", p_min_days: 20, p_min_cents: 123456, p_page: 2, p_export: false }]);
  const [navigation] = find(tree, "ListPagination");
  const pageTwo = new URL(navigation.href(2), "https://loja.example.invalid");
  assert.deepEqual(Object.fromEntries(pageTwo.searchParams), { ...filters, pagina: "2" });
  const csv = await app.export();
  assert.equal(csv.status, 200);
  assert.match(csv.headers.get("Content-Disposition"), /clientes-em-atraso-2026-11-26\.csv/);
  const body = await csv.text();
  assert.match(body, /Cliente QA;06\/11\/2026;20;2;1234,56/);
  assert.doesNotMatch(body, /19100000146|11900000000|;CPF;|Telefone/);
  assert.deepEqual(app.calls[2][1], { ...request[1], p_page: 1, p_export: true });
  assert.deepEqual(app.calls.at(-1), ["record_data_export", { p_scope: "loja/cobrancas", p_filters: ["dias", "q", "valor"],
    p_row_count: 1, p_full_document: false, p_period: {}, p_operator_store: null }]);
});

test("permissions, stale references and incomplete results cannot return a CSV", async () => {
  const denied = setup({ permissions: false });
  assert.equal((await denied.export()).status, 403);
  assert.deepEqual(denied.calls, []);
  const invalid = setup();
  assert.equal((await invalid.export({ ref: "bad" })).status, 400);
  assert.equal((await invalid.export([["dias", "10"], ["dias", "20"]])).status, 400);
  assert.deepEqual(invalid.calls, []);
  const oversize = setup({ databaseError: { code: "54000" } });
  assert.equal((await oversize.export()).status, 413);
  const incomplete = setup({ matched: 2 });
  const response = await incomplete.export();
  assert.equal(response.status, 503);
  assert.equal(response.headers.has("Content-Disposition"), false);
  assert.equal(incomplete.calls.some(([name]) => name === "record_data_export"), false);
  const auditError = setup({ audit: false });
  assert.equal((await auditError.export()).status, 503);
});
