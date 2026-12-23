import assert from "node:assert/strict";
import test from "node:test";
import * as jsxRuntime from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import { loadTs, loadTsTree } from "./_ts-module.mjs";

const { jsx } = jsxRuntime;
const storeId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const month = "2026-11";
const rows = Array.from({ length: 1020 }, (_, index) => ({
  id: String(index + 1).padStart(4, "0"), source: "store", store_id: storeId, document: "00000000000",
  document_type: "cpf", items: [`Item ${index + 1}`], status: "concluido", provider_cost_cents: 50, charged_cents: 60,
  refunded_cents: 0, created_at: "2026-11-10T14:00:00.000Z", application_id: null, stores: { name: "Loja QA" },
}));
const params = { mes: month, loja: storeId, origem: "store" };

function setup({ dataset = rows, salesCount = 6000 } = {}) {
  const queries = [], downloads = [];
  const client = {
    from(table) {
      const query = { table, filters: {}, orders: [] };
      queries.push(query);
      const builder = {
        select(_fields, options) { query.count = options?.count; return builder; },
        gte(column, value) { query.filters.gte = [column, value]; return builder; },
        lt(column, value) { query.filters.lt = [column, value]; return builder; },
        neq() { return builder; },
        match(value) { Object.assign(query.filters, value); return builder; },
        order(column) { query.orders.push(column); return builder; },
        limit(value) { query.limit = value; return builder; },
        range(from, to) { query.range = [from, to]; return builder; },
        then(resolve) {
          if (table === "bureau_consultations") {
            if (query.range && query.range[0] >= dataset.length) return resolve({ error: { code: "PGRST103" } });
            const data = query.range ? dataset.slice(query.range[0], query.range[1] + 1) : dataset.slice(0, query.limit);
            return resolve({ data, error: null, count: query.count ? dataset.length : null });
          }
          if (table === "sales") return resolve({
            data: Array.from({ length: Math.min(salesCount, 1000) }, () => ({ store_id: storeId })), error: null, count: query.count ? salesCount : null,
          });
          return resolve({ data: [], error: null });
        },
      };
      return builder;
    },
    rpc(name) {
      assert.equal(name, "bureau_period_summary");
      return { maybeSingle: async () => ({ data: { charged_cents: 99, store_cost_cents: 70, operator_cost_cents: 10 } }) };
    },
  };
  const hidden = () => null;
  const imports = { "react/jsx-runtime": jsxRuntime, "next/link": { default: "a" } };
  const { default: Page } = loadTsTree("src/app/operador/consultas/page.tsx", {
    ...imports,
    "@/lib/operator/context": { requireOperator: async () => ({ client, membership: { operator_role: "finance" } }) },
    "@/lib/operator/permissions": { operatorCan: () => false },
    "@/components/pending-submit": { PendingSubmit: hidden },
    "@/components/op/icon": { Icon: hidden },
    "@/components/operator/related-nav": { OperatorRelatedNav: hidden },
    "@/components/ui/list-toolbar": { ListToolbar: hidden },
    "@/components/modal-action": { ModalAction: hidden },
    "@/components/ui": { ErrorNote: ({ children }) => jsx("p", { role: "alert", children }) },
    "@/components/ui/data-table": { TableScroll: ({ children }) => jsx("div", { children }) },
    "@/components/list-pagination": loadTs("src/components/list-pagination.tsx", imports),
    "@/components/operator/count-up": { CountUp: ({ value }) => value },
    "@/components/operator/admin-csv-button": { AdminCsvButton: ({ rows }) => { downloads.push(rows); return null; } },
    "@/lib/queries/operator-stores": { loadOperatorStoreOptions: async () => ({ data: [{ id: storeId, name: "Loja QA" }] }) },
    "@/lib/bureau/items": loadTs("src/lib/bureau/items.ts"),
    "@/lib/bureau/run": { loadBureauCatalog: () => { throw new Error("finance opened the consultation catalog"); } },
    "@/lib/ui/labels": { formatCents: String, formatDateTime: String },
    "@/lib/security/document-ref.mjs": { openDocument: () => null },
  });
  return { queries, downloads, render: async params => renderToStaticMarkup(await Page({ searchParams: Promise.resolve(params) })) };
}

test("history reaches the 1001st consultation without changing the filtered masked CSV", async () => {
  const { queries, downloads, render } = setup();
  const html = await render({ ...params, pagina: "21" });
  assert.match(html, /1020 consulta\(s\)/);
  assert.match(html, />Item 1001</);
  assert.match(html, /1001.{1,3}1020 de 1020/);
  assert.match(html, /mes=2026-11&amp;loja=aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa&amp;origem=store/);
  assert.match(html, /CSV e indicadores com as 1\.000 consultas mais recentes do filtro/);
  assert.doesNotMatch(html, /1000 no mês|<th>Custo\/venda<\/th>|00000000000/);
  assert.equal(downloads[0].length, 1001);
  assert.equal(downloads[0][1][3], "CPF ***0000");
  assert.equal(downloads[0].at(-1)[4], "Item 1000");
  assert.deepEqual(queries.filter(query => query.table === "bureau_consultations"), [
    { table: "bureau_consultations", orders: ["created_at", "id"], filters: {
      gte: ["created_at", "2026-11-01T03:00:00.000Z"], lt: ["created_at", "2026-12-01T03:00:00.000Z"], store_id: storeId, source: "store",
    }, count: "exact", range: [1000, 1049] },
    { table: "bureau_consultations", orders: ["created_at", "id"], filters: {
      gte: ["created_at", "2026-11-01T03:00:00.000Z"], lt: ["created_at", "2026-12-01T03:00:00.000Z"], store_id: storeId, source: "store",
    }, count: undefined, limit: 1000 },
  ]);
});

test("a complete history cannot report cost per sale from an incomplete sales count", async () => {
  const { render } = setup({ dataset: rows.slice(0, 2) });
  const html = await render(params);
  assert.match(html, /Custo por venda indisponível com os dados deste recorte/);
  assert.doesNotMatch(html, /<th>Custo\/venda<\/th>|Amostra das/);
  const scoped = setup({ dataset: rows.slice(0, 2), salesCount: 2 });
  const complete = await scoped.render(params);
  assert.match(complete, /<th>Custo\/venda<\/th>/);
  assert.equal(scoped.queries.find(query => query.table === "sales").filters.store_id, storeId);
});

test("an unavailable history page offers to return to the first page with filters", async () => {
  const html = await setup().render({ ...params, pagina: "23" });
  assert.match(html, /Nenhuma consulta nesta p\u00e1gina/);
  assert.match(html, /Ir para a primeira p\u00e1gina/);
});
