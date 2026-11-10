import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import ts from "typescript";

const require = createRequire(import.meta.url);
function load(path, overrides = {}) {
  const source = readFileSync(new URL(path, import.meta.url), "utf8");
  const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  const module = { exports: {} };
  new Function("require", "module", "exports", js)(name => name === "server-only" ? {} : overrides[name] ?? require(name), module, module.exports);
  return module.exports;
}
const batch = load("../src/lib/queries/batch.ts");
const payouts = load("../src/lib/queries/payouts.ts", {
  "@/lib/queries/applications": { searchTerm: raw => ({ text: raw, digits: raw.replace(/\D/g, "") }) },
  "@/lib/queries/batch": batch,
  "@/lib/store/list-filters": { storeFilterDay: value => value },
});

function database(tables, failedTable) {
  const calls = [];
  return { calls, from(table) {
    const call = { table, filters: [], orders: [] }; calls.push(call);
    const query = {
      select(_columns, options) { call.options = options; return this; },
      eq(column, value) { call.filters.push([column, "eq", value]); return this; },
      in(column, value) { call.filters.push([column, "in", value]); return this; },
      or(value) { call.or = value; return this; },
      ilike(column, value) { call.filters.push([column, "ilike", value]); return this; },
      gte(column, value) { call.filters.push([column, "gte", value]); return this; },
      lte(column, value) { call.filters.push([column, "lte", value]); return this; },
      order(column, options) { call.orders.push([column, options]); return this; },
      range(from, to) { call.range = [from, to]; return this; },
      limit(value) { call.limit = value; return this; },
      then(resolve, reject) {
        if (table === failedTable) return Promise.resolve({ data: null, error: { message: "unavailable", code: "XX000" }, count: null }).then(resolve, reject);
        let rows = tables[table] ?? [];
        for (const [column, op, value] of call.filters) {
          if (op === "eq") rows = rows.filter(row => row[column] === value);
          if (op === "in") rows = rows.filter(row => value.includes(row[column]));
          if (op === "ilike") rows = rows.filter(row => String(row[column]).includes(value.replaceAll("%", "")));
        }
        rows = [...rows].sort((a, b) => {
          for (const [column, options] of call.orders) {
            const diff = String(a[column]).localeCompare(String(b[column]));
            if (diff) return options?.ascending === false ? -diff : diff;
          }
          return 0;
        });
        const count = rows.length;
        const [from, to] = call.range ?? [0, (call.limit ?? 1000) - 1];
        return Promise.resolve({ data: rows.slice(from, to + 1), error: null, count }).then(resolve, reject);
      },
    };
    return query;
  } };
}

for (const table of ["customers", "applications", "sales"]) {
  test(`payout search propagates ${table} failure instead of no matches`, async () => {
    const client = database({ customers: [{ id: "customer", store_id: "store" }], applications: [{ id: "application", store_id: "store", customer_id: "customer", status: "sale_completed", protocol: "term" }], sales: [{ id: "sale", store_id: "store", application_id: "application" }] }, table);
    const result = await payouts.findPayoutSaleIds(client, "store", "term");
    assert.ok(result.error);
    assert.equal(result.saleIds, null);
  });
}

test("payout search reads every customer and protocol match, with store isolation and small ID batches", async () => {
  const customers = Array.from({ length: 1205 }, (_, i) => ({ id: `c${i}`, store_id: "store" }));
  const applications = customers.map((customer, i) => ({ id: `a${i}`, store_id: "store", customer_id: customer.id, status: "sale_completed", protocol: "other" }));
  applications.push(...Array.from({ length: 1205 }, (_, i) => ({ id: `protocol${i}`, store_id: "store", customer_id: "outside", status: "sale_completed", protocol: "term" })));
  const sales = applications.map(app => ({ id: `sale-${app.id}`, store_id: "store", application_id: app.id }));
  const client = database({ customers, applications, sales: [...sales, { id: "foreign", store_id: "other", application_id: "a0" }] });
  const result = await payouts.findPayoutSaleIds(client, "store", "term");
  assert.equal(result.error, null);
  assert.equal(result.saleIds.length, 2410);
  assert.ok(result.saleIds.includes("sale-a1204"));
  assert.ok(result.saleIds.includes("sale-protocol1204"));
  assert.ok(!result.saleIds.includes("foreign"));
  assert.ok(client.calls.every(call => call.filters.some(([column, op, value]) => column === "store_id" && op === "eq" && value === "store")));
  assert.ok(client.calls.every(call => call.filters.every(([, op, value]) => op !== "in" || value.length <= 100)));
});

test("database pagination reaches payouts after 500 and keeps exact count and stable order", async () => {
  const rows = Array.from({ length: 675 }, (_, i) => ({ id: String(999 - i).padStart(4, "0"), store_id: "store", status: "completed", source: "entry" }));
  const client = database({ store_payouts: rows });
  const result = await payouts.loadStorePayoutPage(client, "store", payouts.readPayoutFilters({ status: "concluidos", origem: "entrada", de: "2026-11-01", ate: "2026-11-10" }), 12);
  assert.equal(result.count, 675);
  assert.equal(result.rows.length, 50);
  assert.equal(result.rows[0].id, "0449");
  assert.equal(result.page, 12);
  assert.deepEqual(client.calls[0].range, [550, 599]);
  assert.deepEqual(client.calls[0].orders.map(([column]) => column), ["created_at", "id"]);
  assert.equal(client.calls[0].options.count, "exact");
  assert.ok(client.calls[0].filters.some(([column, op, value]) => column === "created_at" && op === "gte" && value === "2026-11-01T00:00:00-03:00"));
});

test("out of range payout page reloads the last real page", async () => {
  const client = database({ store_payouts: Array.from({ length: 675 }, (_, i) => ({ id: String(i), store_id: "store" })) });
  const result = await payouts.loadStorePayoutPage(client, "store", payouts.readPayoutFilters({}), 999);
  assert.equal(result.page, 14);
  assert.equal(result.rows.length, 25);
});

test("payout export refuses failed search and never produces an empty CSV", async () => {
  let loaded = false;
  const { GET } = load("../src/app/loja/repasses/exportar/route.ts", {
    "@/lib/auth/access": { getAccessContext: async () => ({ membership: { active: true, role: "store_admin", store_id: "store" }, client: { rpc: async () => ({ data: false, error: null }) } }) },
    "@/lib/store/permissions": { storeCan: () => true },
    "@/lib/queries/batch": batch,
    "@/lib/queries/billing": { loadSaleContexts: async () => new Map() },
    "@/lib/queries/payouts": { ...payouts, findPayoutSaleIds: async () => ({ saleIds: null, error: { message: "unavailable" } }), loadStorePayouts: async () => { loaded = true; return { rows: [], error: null }; } },
    "@/lib/ui/labels": { PAYOUT_STATUS: {} },
  });
  const response = await GET(new Request("https://example.test/loja/repasses/exportar?q=term"));
  assert.equal(response.status, 503);
  assert.equal(loaded, false);
});

function nodes(tree, predicate) {
  if (Array.isArray(tree)) return tree.flatMap(node => nodes(node, predicate));
  if (!tree || typeof tree !== "object") return [];
  return [...(predicate(tree) ? [tree] : []), ...nodes(tree.props?.children, predicate)];
}

test("store page preserves filters and real totals after page ten, and search failure is recoverable", async () => {
  let failSearch = false, loads = 0;
  const components = new Proxy({}, { get: (_, name) => name === "__esModule" ? true : String(name) });
  const page = load("../src/app/loja/repasses/page.tsx", new Proxy({
    "@/lib/ui/search-params.mjs": { queryText: value => value ?? "" },
    "@/lib/store/list-filters": { storeListPage: value => Number(value) || 1 },
    "next/link": { __esModule: true, default: "Link" },
    "@/lib/ui/labels": { formatCents: String, formatDateTime: String, STORE_PAYOUT_STATUS: {} },
    "@/lib/store/context": { requireStoreCan: async () => ({ storeId: "store", client: {
      from: () => ({ select() { return this; }, eq() { return this; }, maybeSingle: async () => ({ data: { payout_method: "pix" }, error: null }) }),
      rpc: async name => ({ data: name === "payout_summary" ? [] : [{ filter_count: 675, filter_cents: 12000 }], error: null }),
    } }) },
    "@/lib/queries/batch": { selectByIds: async () => ({ data: [], error: null }) },
    "@/lib/queries/billing": { loadSaleContexts: async () => new Map() },
    "@/lib/queries/payouts": { ...payouts,
      findPayoutSaleIds: async () => failSearch ? { saleIds: null, error: { message: "unavailable" } } : { saleIds: ["sale"], error: null },
      loadStorePayoutPage: async (_client, _store, _filters, at) => { loads++; return { rows: [], count: 675, page: at, error: null }; },
    },
  }, { get(target, name) { return name === "lucide-react" || name.startsWith("@/components/") ? components : target[name]; } })).default;
  const tree = await page({ searchParams: Promise.resolve({ q: "Maria", status: "concluidos", origem: "entrada", pagina: "12" }) });
  const pager = nodes(tree, node => node.type === "ListPagination")[0];
  assert.equal(pager.props.count, 675);
  assert.equal(pager.props.page, 12);
  const next = new URL(pager.props.href(13), "https://example.test");
  assert.equal(next.searchParams.get("q"), "Maria");
  assert.equal(next.searchParams.get("status"), "concluidos");
  assert.equal(next.searchParams.get("origem"), "entrada");
  assert.equal(next.searchParams.get("pagina"), "13");
  failSearch = true;
  const failed = await page({ searchParams: Promise.resolve({ q: "Maria" }) });
  assert.equal(loads, 1);
  assert.equal(nodes(failed, node => node.type === "ListPagination").length, 0);
  assert.equal(nodes(failed, node => node.type === "StoreResultSummary").length, 0);
  assert.ok(nodes(failed, node => node.type === "ErrorNote" && node.props.retry).length);
  assert.equal(nodes(failed, node => node.props?.className === "empty-state").length, 0);
});
