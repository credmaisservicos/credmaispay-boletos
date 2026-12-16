import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import ts from "typescript";
import { operatorCan } from "../src/lib/operator/permissions.ts";
import * as storeDirectory from "../src/lib/operator/store-directory.mjs";
import * as activeUnit from "../src/lib/store/active-unit.mjs";

const require = createRequire(import.meta.url);
const components = new Proxy({}, { get: (_, name) => name === "__esModule" ? true : String(name) });
function load(path, overrides = {}) {
  const js = ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} };
  new Function("require", "module", "exports", js)(name => {
    if (Object.hasOwn(overrides, name)) return overrides[name];
    if (name === "react" || name === "react/jsx-runtime" || name === "zod") return require(name);
    if (name === "server-only") return {};
    if (name.endsWith(".css")) return {};
    if (name === "@/lib/store/health") return load("../src/lib/store/health.ts");
    if (name === "@/lib/operator/store-directory.mjs") return storeDirectory;
    if (name === "@/lib/store/active-unit.mjs") return activeUnit;
    if (name === "@/lib/store/registration") return { STORE_SEGMENTS: { otica: "\u00d3tica" } };
    if (name === "@/lib/operator/portfolio-report") return load("../src/lib/operator/portfolio-report.ts");
    if (name === "@/lib/preview/client") return { isPreviewMode: async () => false };
    if (name === "./portfolio-roll-rate") return { PortfolioRollRate: "PortfolioRollRate" };
    if (name === "./provision-form") return { ProvisionForm: "ProvisionForm" };
    if (name.startsWith("./operator-reconciliation-")) return components;
    if (name === "next/link") return { __esModule: true, default: "Link" };
    if (name === "@/lib/operator/page-slice") return load("../src/lib/operator/page-slice.ts");
    if (name === "@/lib/operator/finance-view") return load("../src/lib/operator/finance-view.ts");
    if (name === "@/components/operator/admin-ui") return load("../src/components/operator/admin-ui.tsx");
    if (name === "@/lib/operator/portfolio-roll-rate") return { loadRollRate: async () => null, rollRateRows: () => [] };
    if (name === "@/components/operator/admin-csv-button") return { AdminCsvButton: "AdminCsvButton" };
    if (name === "@/lib/operator/saved-list-filters") return load("../src/lib/operator/saved-list-filters.ts", {
      "@/lib/store/list-filters": { storeFilterDay: String },
      "@/lib/ui/labels": { formatDay: String },
    });
    if (name === "@/lib/queries/batch") return load("../src/lib/queries/batch.ts");
    if (name === "@/lib/queries/operator-stores") return load("../src/lib/queries/operator-stores.ts");
    if (name === "@/components/list-pagination") return { ...components, positivePage: () => 1, ListPagination: "ListPagination" };
    if (name === "lucide-react" || name.startsWith("@/components/") || name.startsWith("@/app/actions/")) return components;
    throw Error(`Unexpected import ${name}`);
  }, module, module.exports);
  return module.exports;
}
function nodes(tree, predicate) {
  if (Array.isArray(tree)) return tree.flatMap(item => nodes(item, predicate));
  if (!tree || typeof tree !== "object") return [];
  if (typeof tree.type === "function") return nodes(tree.type(tree.props), predicate);
  return [...(predicate(tree) ? [tree] : []), ...nodes(tree.props?.children, predicate)];
}
const text = tree => Array.isArray(tree) ? tree.map(text).join(" ") : tree && typeof tree === "object" ? typeof tree.type === "function" ? text(tree.type(tree.props)) : text(tree.props?.children) : String(tree ?? "");
const charts = load("../src/components/charts.tsx");
test("line charts preserve negative values and draw them inside the plot", () => {
  for (const values of [[-300, -100], [-300, 200], [100, 200]]) {
    const tree = charts.LineChart({ title: "Revenue", points: values.map((value, index) => ({ key: String(index), label: String(index), value, display: String(value) })) });
    const marks = nodes(tree, node => node.props.className?.startsWith("cx-pt"));
    assert.equal(marks.length, 2, "negative-only revenue must remain visible");
    const positions = marks.map(mark => Number.parseFloat(mark.props.style["--y"]));
    assert.ok(positions.every(position => position >= 0 && position <= 100));
    assert.ok(positions[0] > positions[1], "higher values must be higher on the plot");
  }
});
test("funnel shows sales from older requests even when no new request arrived", () => {
  const tree = charts.FunnelChart({ title: "Movement", steps: [{ label: "Received", value: 0 }, { label: "Sales", value: 3 }] });
  assert.equal(nodes(tree, node => node.type === "li").length, 2);
  assert.doesNotMatch(text(tree), /Sem solicita\u00e7\u00f5es/);
});
test("empty charts are drawn at zero and negative comparison stays within the plot", () => {
  const flat = nodes(charts.LineChart({ title: "Empty", points: [{ key: "1", label: "Jan", value: 0 }, { key: "2", label: "Feb", value: 0 }] }), node => node.props.className === "cx-line-path")[0].props.d;
  assert.ok([...flat.matchAll(/[ML]([\d.]+) ([\d.]+)/g)].every(match => Number(match[2]) === 190));
  assert.match(text(charts.FunnelChart({ title: "Empty", steps: [{ label: "Received", value: 0 }] })), /Received/);
  const tree = charts.LineChart({ title: "Compare", points: [{ key: "1", label: "Jan", value: 100, compare: -100 }, { key: "2", label: "Feb", value: 200, compare: -200 }] });
  const path = nodes(tree, node => node.props.className === "cx-line-compare")[0].props.d;
  const coords = [...path.matchAll(/[ML]([\d.]+) ([\d.]+)/g)].map(match => Number(match[2]));
  assert.equal(coords.length, 2);
  assert.ok(coords.every(coord => coord >= 0 && coord <= 190));
});

function client({ rpc = {}, tables = {} } = {}) {
  return {
    rpc: async name => rpc[name] ?? { data: [], error: null },
    from: name => new Proxy({}, { get: (_, key) => key === "then" ? resolve => resolve(tables[name] ?? { data: [], error: null, count: 0 }) : () => clientQuery(name) }),
  };
  function clientQuery(name) {
    return new Proxy({}, { get: (_, key) => key === "then" ? resolve => resolve(tables[name] ?? { data: [], error: null, count: 0 }) : () => clientQuery(name) });
  }
}
const labels = { formatCents: String, formatDateTime: String, formatDay: String, formatMonth: String, todayInBrazil: () => "2026-11-10", PAYOUT_STATUS: {} };
function page(path, db, overrides = {}) {
  return load(path, {
    "@/lib/operator/context": { requireOperator: async () => ({ client: db, user: { id: "operator-qa" }, membership: { operator_role: "admin" } }) },
    "@/lib/operator/permissions": { operatorCan: () => true },
    "@/lib/ui/labels": labels,
    ...overrides,
  }).default({ searchParams: Promise.resolve({}) });
}
const failure = { data: null, error: { message: "unavailable" } };
test("ratings cards use full filtered totals independently of the list and CSV", async () => {
  const storeId = "10000000-0000-4000-8000-000000000001";
  const purchase = { id: "last-1", store_id: storeId, sale_id: "sale-1", store_stars: 5, service_stars: 5, comment: "Boa compra", created_at: "2026-11-26" };
  const db = client({ tables: { customer_ratings: { data: [purchase], error: null } } });
  const calls = [];
  db.rpc = async (name, filters) => {
    calls.push([name, filters]);
    return { data: [{ group_name: "store", stars: 5, total: 300 }, { group_name: "store", stars: 1, total: 1 }, { group_name: "support", stars: 4, total: 1001 }], error: null };
  };
  const render = load("../src/app/operador/avaliacoes/page.tsx", {
    "@/lib/operator/context": { requireOperator: async () => ({ client: db }) },
    "@/lib/ui/labels": labels,
    "@/lib/queries/operator-stores": { loadOperatorStoreOptions: async () => ({ data: [], error: null }) },
  }).default;
  const filters = { loja: storeId, nota: "5", comentario: "1" };
  const tree = await render({ searchParams: Promise.resolve(filters) });
  assert.deepEqual(calls, [["operator_ratings_totals", { p_store_id: storeId, p_score: 5, p_comments: true }]]);
  const store = text(nodes(tree, (node) => node.type === "section" && text(node).includes("nas compras"))[0]);
  assert.match(store, /301\s+avalia\u00e7\u00f5es/);
  assert.match(store, /5\s+★\s+300/);
  assert.match(text(tree), /4,0.*1001/);
  assert.equal(nodes(tree, (node) => node.type === "AdminCsvButton")[0].props.rows.length, 2);
  assert.match(text(tree), /1\s+de 301/);
  db.rpc = async () => failure;
  const failed = await render({ searchParams: Promise.resolve(filters) });
  assert.match(text(failed), /carregar o resumo das/);
  assert.equal(nodes(failed, (node) => node.props.className?.includes("av-score")).length, 0);
  assert.equal(nodes(failed, (node) => node.type === "AdminCsvButton")[0].props.rows.length, 2);
});

test("payout summary and monthly failures never render zero metrics or an empty chart", async () => {
  const tree = await page("../src/app/operador/repasses/page.tsx", client({ rpc: { payout_status_summary: failure, payout_monthly: failure } }), {
    "@/lib/operator/payouts": { ADVANCE_PAGE: 6, loadAdvanceQueue: async () => ({ rows: [], count: 0, page: 1, amount_cents: 0, gross_cents: 0, commission_cents: 0, oldest_at: null, error: null }), OPERATOR_PAYOUT_FILTERS: [{ key: "pendentes", label: "Pendentes", status: "pending" }], readOperatorPayoutFilters: () => ({ filter: { key: "pendentes", label: "Pendentes", status: "pending" } }), loadOperatorPayoutPage: async () => ({ rows: [], count: 0, page: 1, amount_cents: 0, by_customer: [], error: null }) },
    "@/lib/queries/batch": { selectByIds: async () => ({ data: [] }) },
    "@/lib/queries/billing": { loadSaleContexts: async () => new Map() },
    "@/lib/bank/asaas-api": { getBankConfig: () => null },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => null },
  });
  const metrics = nodes(tree, node => node.type === "article" && node.props.className === "a2-metric");
  assert.equal(metrics.length, 4);
  assert.match(text(metrics.find(metric => text(metric).includes("A aprovar"))), /0/);
  const failedStatuses = metrics.filter(metric => !text(metric).includes("A aprovar"));
  assert.ok(failedStatuses.every(metric => text(metric).includes("\u2014") && text(metric).includes("Resumo indispon\u00edvel")));
  assert.equal(nodes(tree, node => node.props.className === "opd-months").length, 0);
  assert.match(text(tree), /carregar as.*por m/i);
  assert.ok(nodes(tree, node => node.type === "a" && node.props.href?.includes("filtro=pendentes")).length > 0);
  assert.match(text(tree), /carregar o resumo das/);
  assert.doesNotMatch(text(tree), /Envios conclu\u00eddos\s*0/);
});

test("reconciliation failure distinguishes unknown totals from no pending money", async () => {
  const tree = await page("../src/app/operador/conciliacao/page.tsx", client({ rpc: { operator_reconciliation_summary: failure, operator_reconciliation_page: failure } }), {
    "@/lib/operator/reconciliation": { RECONCILIATION_KINDS: { unknown_charge: { label: "Unknown" } }, RECONCILIATION_KIND_KEYS: ["unknown_charge"], isReconciliationKind: () => false },
  });
  const metrics = nodes(tree, node => node.type === "article" && node.props.className === "a2-metric");
  assert.equal(metrics.length, 3);
  assert.doesNotMatch(text(tree), /Nada a conferir|nada em aberto/);
  const select = nodes(tree, node => node.type === "select" && node.props.name === "tipo")[0];
  assert.ok(select);
  assert.match(text(select), /Todos os tipos/);
  assert.doesNotMatch(text(select), /\(0\)/);
});

const directoryPath = "../src/app/operador/lojas/page.tsx";
const directoryStore = { id: "11000000-0000-4000-8000-000000000001", name: "Example", active: true };
const directoryMetric = { store_id: directoryStore.id, blocked: false, sold_cents: 50000, open_cents: 10000, overdue_cents: 3000, open_count: 2 };
const directoryTables = { stores: { data: [directoryStore], error: null } };
const directoryOverrides = {
  "@/lib/ui/search-params.mjs": { queryText: () => "" },
  "@/lib/store/registration": { registrationMissing: () => [], STORE_SEGMENTS: {} },
  "@/lib/ui/dates": { addDays: () => "2026-10-11" },
};

test("missing, unavailable, malformed or duplicate directory metrics remain explicit", async () => {
  for (const response of [
    failure,
    { data: [], error: null },
    { data: [{ ...directoryMetric, blocked: "false" }], error: null },
    { data: [directoryMetric, { ...directoryMetric, blocked: true }], error: null },
  ]) {
    const db = client({ tables: directoryTables, rpc: { operator_store_directory_snapshot: response } });
    const tree = await page(directoryPath, db, directoryOverrides);
    const status = nodes(tree, node => node.type === "span" && node.props.className?.startsWith("a2-badge"));
    assert.equal(status.length, 1);
    assert.match(status[0].props.className, /warning/);
    assert.match(text(status[0]), /indispon\u00edvel/i);
    assert.ok(nodes(tree, node => node.type === "ErrorNote" && node.props.retry).length > 0);
    assert.doesNotMatch(text(tree), /50000|10000/);
  }
});

test("confirmed billing states retain active and blocked labels", async () => {
  for (const blocked of [false, true]) {
    const db = client({ tables: directoryTables, rpc: { operator_store_directory_snapshot: { data: [{ ...directoryMetric, blocked }], error: null } } });
    const tree = await page(directoryPath, db, directoryOverrides);
    const status = nodes(tree, node => node.type === "span" && node.props.className?.startsWith("a2-badge"))[0];
    assert.equal(text(status), blocked ? "Bloqueada por atraso na ades\u00e3o" : "Ativa");
    assert.match(status.props.className, blocked ? /danger/ : /success/);
    assert.equal(nodes(tree, node => node.type === "ErrorNote").length, 0);
  }
});

test("operator directory accepts every UUID format returned by PostgreSQL", async () => {
  const id = "10000000-0000-0000-0000-000000000001";
  const db = client({
    tables: { stores: { data: [{ ...directoryStore, id }], error: null } },
    rpc: { operator_store_directory_snapshot: { data: [{ ...directoryMetric, store_id: id }], error: null } },
  });
  const tree = await page(directoryPath, db, directoryOverrides);
  assert.equal(nodes(tree, node => node.type === "ErrorNote").length, 0);
  assert.match(text(tree), /50000/);
});

test("directory starts one snapshot while its store list is still loading", async () => {
  const db = client();
  const calls = [];
  const render = page(directoryPath, db, {
    ...directoryOverrides,
    "@/lib/queries/batch": { selectAllPages: async () => {
      calls.push("stores started");
      await new Promise(resolve => setImmediate(resolve));
      calls.push("stores finished");
      return directoryTables.stores;
    } },
  });
  db.rpc = async (name, args) => {
    calls.push([name, args]);
    const newlyCreatedStore = { ...directoryMetric, store_id: "11000000-0000-4000-8000-000000000002" };
    return { data: [directoryMetric, newlyCreatedStore], error: null };
  };
  const tree = await render;
  assert.deepEqual(calls, [
    "stores started",
    ["operator_store_directory_snapshot", { p_since: "2026-10-11" }],
    "stores finished",
  ]);
  assert.equal(nodes(tree, node => node.type === "ErrorNote").length, 0);
  assert.match(text(tree), /50000/);
});
test("financial report passes negative revenue to its chart unchanged", async () => {
  const tree = await page("../src/app/operador/relatorios/page.tsx", client({ rpc: { financial_report: { data: [{ month: "2026-10-01", credmais_revenue_cents: -150 }, { month: "2026-11-01", credmais_revenue_cents: 0 }], error: null } } }), {
    "@/lib/queries/reports": { REPORT_PERIODS: [{ key: "12", label: "12 meses" }], reportPeriod: () => ({ period: { key: "12", label: "12 meses", months: 12 }, from: "2025-12-01", to: "2026-11-10" }), numericRows: rows => rows ?? [] },
  });
  const chart = nodes(tree, node => node.type === "svg" && node.props["aria-label"]?.startsWith("Resultado bruto:"))[0];
  assert.ok(chart);
  assert.match(chart.props["aria-label"], /-R\\$ 1,50|R\\$ -1,50|-150/);
  assert.ok(nodes(tree, node => node.type === "Link" && node.props.href?.startsWith("/operador/relatorios/recebimentos?")).length > 0);
});
test("financial report compares with the previous window of the same length and survives its failure", async () => {
  const calls = [];
  const db = previous => ({ ...client(), rpc: async (name, args) => { calls.push([name, args]); return name === "financial_report" ? args?.p_from === "2025-12-01" ? { data: [{ month: "2026-10-01", credmais_revenue_cents: 90 }, { month: "2026-11-01", credmais_revenue_cents: 100 }], error: null } : previous : { data: [], error: null }; } });
  const overrides = { "@/lib/queries/reports": { REPORT_PERIODS: [{ key: "12", label: "12 meses" }], reportPeriod: () => ({ period: { key: "12", label: "12 meses", months: 12 }, from: "2025-12-01", to: "2026-11-10" }), numericRows: rows => rows ?? [] },
    "@/lib/operator/context": { requireOperator: async () => ({ client: db({ data: [{ month: "2024-11-01", credmais_revenue_cents: 30 }, { month: "2024-12-01", credmais_revenue_cents: 40 }], error: null }), membership: { operator_role: "finance" } }) },
    "@/lib/operator/permissions": { operatorCan }, "@/lib/ui/labels": labels };
  const tree = await load("../src/app/operador/relatorios/page.tsx", overrides).default({ searchParams: Promise.resolve({ comparar: "1" }) });
  assert.ok(calls.some(([, args]) => args?.p_from === "2024-12-01" && args?.p_to === "2025-11-30"), "previous window ends the day before the current one");
  assert.ok(nodes(tree, node => node.type === "title").some(node => text(node).includes("anterior: 40")));
  overrides["@/lib/operator/context"] = { requireOperator: async () => ({ client: db({ data: null, error: { message: "x" } }), membership: { operator_role: "finance" } }) };
  const failed = await load("../src/app/operador/relatorios/page.tsx", overrides).default({ searchParams: Promise.resolve({ comparar: "1" }) });
  assert.ok(nodes(failed, node => node.type === "svg" && node.props["aria-label"]?.startsWith("Resultado bruto:")).length > 0);
});
