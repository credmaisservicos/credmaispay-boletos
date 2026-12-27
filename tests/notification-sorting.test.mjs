import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import ts from "typescript";
import { readFileSync } from "node:fs";
import { readSource } from "./_source.mjs";

const require = createRequire(import.meta.url);
const components = new Proxy({}, { get: (_, name) => name === "__esModule" ? true : String(name) });
function load(path, overrides = {}) {
  const source = readFileSync(new URL(path, import.meta.url), "utf8"); // raw: compiled
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} };
  new Function("require", "module", "exports", js)(name => {
    if (Object.hasOwn(overrides, name)) return overrides[name];
    if (name.endsWith(".css")) return {};
    // Sections split next to a page load for real, with the same overrides.
    if (name.startsWith("./")) return load(new URL(`${name}.tsx`, new URL(path, import.meta.url)), overrides);
    if (name === "react/jsx-runtime" || name === "zod") return require(name);
    if (name === "next/link") return { __esModule: true, default: "Link" };
    if (name === "@/lib/operator/system-module") return load("../src/lib/operator/system-module.ts");
    if (name === "lucide-react" || name.startsWith("@/components/") || name.startsWith("@/app/actions/")) return components;
    throw Error(`Unexpected import ${name}`);
  }, module, module.exports);
  return module.exports;
}
function nodes(tree, predicate) {
  if (Array.isArray(tree)) return tree.flatMap(item => nodes(item, predicate));
  if (!tree || typeof tree !== "object") return [];
  // Sections split into local components render inline, as React would.
  if (typeof tree.type === "function") return [...(predicate(tree) ? [tree] : []), ...nodes(tree.type(tree.props), predicate)];
  return [...(predicate(tree) ? [tree] : []), ...Object.values(tree.props ?? {}).flatMap(value => nodes(value, predicate))];
}
const text = tree => Array.isArray(tree) ? tree.map(text).join(" ") : tree && typeof tree === "object" ? text(typeof tree.type === "function" ? tree.type(tree.props) : tree.props?.children) : String(tree ?? "");
const notifications = load("../src/lib/ui/notifications.ts");
test("notification groups only contain distinct event types already understood by the product", () => {
  const source = readSource(new URL("../src/lib/ui/notifications.ts", import.meta.url));
  const known = new Set([...source.matchAll(/case "([^"]+)":/g)].map(match => match[1]));
  const events = notifications.NOTIFICATION_TYPES.flatMap(type => type.events);
  assert.equal(new Set(events).size, events.length);
  assert.ok(events.every(event => known.has(event)));
  assert.equal(notifications.notificationTypeFilter("__proto__"), undefined);
  assert.equal(notifications.notificationTypeFilter(["financeiro"]), undefined);
});
const storeListPage = value => Math.max(1, Number.parseInt(value ?? "1", 10) || 1);
function chain(result, calls = []) {
  return new Proxy({}, { get: (_, key) => key === "then" ? resolve => resolve(result) : (...args) => { calls.push([key, ...args]); return chain(result, calls); } });
}
function notificationList() {
  const calls = [];
  const client = { from: () => chain({ data: [{ id: "notice", event_type: "payout.created", href: "/operador/repasses", details: {}, created_at: "2026-11-10" }], count: 120, error: null }, calls) };
  const list = load("../src/components/notification-list.tsx", { "@/components/chronicle/page-header": { PageHeader: "PageHeader" }, "@/lib/ui/notifications": notifications, "@/lib/ui/labels": { formatDateTime: String }, "@/lib/store/list-filters": { storeListPage } }).NotificationList;
  return { calls, render: options => list({ client, area: "operator", ...options }) };
}
test("notification type restricts the database before pagination and survives every navigation", async () => {
  const { calls, render } = notificationList();
  const tree = await render({ type: "financeiro", onlyUnread: true, page: "2" });
  const filterAt = calls.findIndex(call => call[0] === "in" && call[1] === "event_type");
  assert.ok(filterAt >= 0, "filter must be sent to the database");
  assert.ok(filterAt < calls.findIndex(call => call[0] === "range"));
  assert.ok(calls[filterAt][2].includes("payout.created"));
  assert.ok(!calls[filterAt][2].includes("application.approved"));
  for (const link of nodes(tree, node => node.type === "Link" && /notificacoes/.test(node.props.href))) assert.equal(new URL(link.props.href, "https://test").searchParams.get("tipo"), "financeiro");
  const pagination = nodes(tree, node => node.type === "ListPagination")[0];
  const next = new URL(pagination.props.href(3), "https://test");
  assert.equal(next.searchParams.get("tipo"), "financeiro");
  assert.equal(next.searchParams.get("filtro"), "nao-lidas");
  assert.equal(next.searchParams.get("pagina"), "3");
  for (const form of nodes(tree, node => node.type === "form" && node.props.action)) assert.ok(nodes(form, node => node.type === "input" && node.props.name === "tipo" && node.props.value === "financeiro").length);
});
test("invalid notification types never reach database filters", async () => {
  const { calls, render } = notificationList();
  await render({ type: "payout.created),secret.eq.x" });
  assert.equal(calls.filter(call => call[0] === "in").length, 0);
});
test("notification pages forward their selected type to the shared list", async () => {
  for (const area of ["loja", "operador"]) {
    const filtered = [];
    const query = new Proxy({}, { get: (_, key) => key === "then" ? resolve => resolve({ data: [], count: 0, error: null }) : (...args) => { if (key === "in") filtered.push(args); return query; } });
    const page = load(`../src/app/${area}/notificacoes/page.tsx`, {
      "@/lib/store/context": { requireStore: async () => ({ client: {} }) },
      "@/lib/operator/context": { requireOperator: async () => ({ client: { from: () => query } }) },
      "@/lib/ui/notifications": notifications,
      "@/lib/store/list-filters": { storeListPage },
      "@/lib/ui/labels": { formatDay: String },
    }).default;
    const tree = await page({ searchParams: Promise.resolve({ tipo: "financeiro" }) });
    if (area === "loja") assert.equal(nodes(tree, node => node.props?.type === "financeiro").length, 1);
    else assert.deepEqual(filtered[0], ["event_type", notifications.NOTIFICATION_TYPES.find(item => item.key === "financeiro").events]);
  }
});
test("notification actions preserve validated folder, type and page without changing bulk-read scope", async () => {
  for (const area of ["operator", "store_admin"]) {
    const calls = [];
    const overrides = {
      "next/navigation": { redirect: url => { throw new Error(url); } }, "next/cache": { revalidatePath() {} },
      "@/lib/auth/access": { getAccessContext: async () => ({ membership: { active: true, role: area }, user: { id: "own-user" }, client: { rpc: async () => ({ error: null }), from: () => chain({ error: null }, calls) } }) },
      "@/lib/customer/session": {}, "@/lib/operator/report-presets": {},
      "@/lib/store/active-unit": { requestUnitSelection: async () => ({ requested: null, explicit: false }) },
      "@/lib/store/list-filters": { storeListPage }, "@/lib/ui/notifications": notifications,
    };
    const manage = load("../src/app/actions/personal-organization.ts", overrides).manageNotifications;
    const markAll = load("../src/app/actions/notifications.ts", overrides).markAllNotificationsRead;
    for (const action of [manage, markAll]) {
      const form = new FormData();
      for (const [key, value] of Object.entries({ filtro: "nao-lidas", tipo: "financeiro", pagina: "2", operation: "read", ids: "00000000-0000-4000-8000-000000000001" })) form.set(key, value);
      await assert.rejects(action(form), error => {
        const url = new URL(error.message, "https://test");
        assert.equal(url.pathname, `${area === "operator" ? "/operador" : "/loja"}/notificacoes`);
        assert.equal(url.searchParams.get("tipo"), "financeiro");
        assert.equal(url.searchParams.get("filtro"), "nao-lidas");
        assert.equal(url.searchParams.get("pagina"), "2");
        return true;
      });
    }
    assert.ok(calls.some(call => call[0] === "eq" && call[1] === "user_id" && call[2] === "own-user"));
    assert.ok(!calls.some(call => call[0] === "in" && call[1] === "event_type"), "read all still includes every active type");
  }
});

const rows = [{ store_id: "a", store_name: "Loja A", name: "Loja A", store: "Loja A", store_active: true, segment: null, sold_cents: 100, received_cents: 100, sales_cents_now: 100, sales_cents_before: 50, forms: 1, submitted: 1, applications: 1, approved: 1, rejected: 0, cancelled: 0, sales: 1, open_cents: 100, overdue_cents: 10, payout_pending_cents: 0, payout_completed_cents: 0 }, { store_id: "b", store_name: "Loja B", name: "Loja B", store: "Loja B", store_active: true, segment: null, sold_cents: 200, received_cents: 200, sales_cents_now: 200, sales_cents_before: 50, forms: 2, submitted: 2, applications: 2, approved: 2, rejected: 0, cancelled: 0, sales: 2, open_cents: 200, overdue_cents: 20, payout_pending_cents: 0, payout_completed_cents: 0 }];
function reportPage(route, params, storeRows = rows) {
  const db = { from: () => chain({ data: [], count: 0, error: null }), rpc: name => chain({ data: name === "operator_dashboard" || name === "stores_health" ? storeRows : name === "operator_insights" ? { funnel: { forms: 3, submitted: 3, approved: 3, sales: 3, paid_off: 0 }, by_store: storeRows, by_hour: { 9: 3 }, by_weekday: {}, by_city: [], by_segment: [], agreements: {}, cancellations: {}, inactive_stores: [], refusal_alerts: [], contacts_to_fix: 0, first_unpaid: [] } : name === "analyst_stats" ? {} : name === "collection_recovery" ? null : [], error: null }) };
  const page = load(`../src/app/operador/${route}/page.tsx`, {
    "./dashboard-filters": load("../src/app/operador/painel/dashboard-filters.ts", { "@/lib/ui/dates": load("../src/lib/ui/dates.ts") }),
    "@/lib/operator/context": { requireOperator: async () => ({ client: db, membership: { operator_role: "admin" } }) },
    "@/lib/operator/permissions": { operatorCan: () => true }, "@/lib/store/registration": { STORE_SEGMENTS: {} },
    "@/lib/ui/dates": { addDays: () => "2026-10-11", daysSince: () => 0, monthBefore: () => "2025-12" },
    "@/lib/ui/labels": { formatCents: String, formatDateTime: String, formatDay: String, todayInBrazil: () => "2026-11-10", waitLabel: String },
  }).default;
  return page({ searchParams: Promise.resolve(params) });
}
for (const [route, column, other] of [["painel", "vendido", "recebido"], ["indicadores", "fichas", "enviadas"], ["saude-lojas", "vendas", "aberto"]]) {
  test(`${route} sorts ascending, toggles direction, and preserves filters`, async () => {
    const tree = await reportPage(route, { ordem: column, direcao: "asc", q: "Loja", periodo: "90", pagina: "2" });
    const header = nodes(tree, node => node.type === "th" && node.props["aria-sort"] === "ascending")[0];
    assert.ok(header, "ascending sort must have accessible state");
    const tableLabel = route === "painel" ? "Resultados financeiros por loja" : route === "indicadores" ? "Indicadores por loja" : "Indicadores de saúde por loja";
    const sortedRows = nodes(nodes(tree, node => node.type === "AdminTable" && node.props.label === tableLabel)[0], node => node.type === "tbody")[0].props.children;
    assert.match(text(sortedRows[0]), /Loja A/);
    const same = new URL(nodes(header, node => node.type === "Link")[0].props.href, "https://test");
    assert.equal(same.searchParams.get("direcao"), "desc");
    assert.equal(same.searchParams.get("pagina"), null, "sort change starts on page one");
    assert.equal(same.searchParams.get("periodo"), "90");
    if (route === "painel") assert.equal(same.searchParams.get("q"), "Loja");
    const fresh = nodes(tree, node => node.type === "Link" && new URL(node.props.href, "https://test").searchParams.get("ordem") === other)[0];
    assert.equal(new URL(fresh.props.href, "https://test").searchParams.get("direcao"), "desc");
    const descending = await reportPage(route, { ordem: column, direcao: "invalid" });
    assert.ok(nodes(descending, node => node.type === "th" && node.props["aria-sort"] === "descending").length);
    const descendingTable = nodes(descending, node => node.type === "AdminTable" && node.props.label === tableLabel)[0];
    assert.match(text(nodes(descendingTable, node => node.type === "tbody")[0].props.children[0]), /Loja B/);
  });
}
test("hour bars expose their values to keyboard and assistive technology", async () => {
  const tree = await reportPage("indicadores", {});
  const hours = nodes(tree, node => node.type === "AdminTable" && node.props.label === "Solicitações por hora")[0];
  assert.ok(hours, "hourly values remain available in a labelled table");
  assert.match(text(hours.props.children), /09\s*:\s*00/);
  assert.match(text(hours.props.children), /3/);
});
test("dashboard pagination, search and period controls retain sorting", async () => {
  const many = Array.from({ length: 25 }, (_, index) => ({ ...rows[0], store_id: String(index), store_name: `Loja ${index}`, sold_cents: index }));
  const tree = await reportPage("painel", { ordem: "vendido", direcao: "asc", q: "Loja", periodo: "90" }, many);
  const pagination = nodes(tree, node => node.type === "AdminPagination")[0];
  const next = new URL(pagination.props.href(2), "https://test");
  assert.equal(next.searchParams.get("direcao"), "asc");
  assert.equal(next.searchParams.get("q"), "Loja");
  assert.equal(next.searchParams.get("pagina"), "2");
  const period = nodes(tree, node => node.type === "form" && node.props.className === "a2-filter-form")[0];
  assert.equal(nodes(period, node => node.type === "input" && node.props.name === "direcao")[0].props.value, "asc");
  assert.equal(nodes(period, node => node.type === "input" && node.props.name === "q")[0].props.value, "Loja");
  const search = nodes(tree, node => node.type === "form" && node.props.action === "/operador/painel#lojas")[0];
  assert.equal(nodes(search, node => node.type === "input" && node.props.name === "direcao")[0].props.value, "asc");
});
test("dashboard keeps its primary action and export reachable in the heading", async () => {
  const tree = await reportPage("painel", {
    periodo: "90", desde: "2026-11-01", q: " Loja ", ordem: "recebido", direcao: "asc", pagina: "2",
  });
  const heading = nodes(tree, node => node.type === "AdminHeading")[0];
  assert.ok(heading, "the dashboard uses the shared operator heading");
  const actions = nodes(heading.props.actions, node => ["Link", "a"].includes(node.type));
  assert.ok(actions.some(node => node.props.href === "/operador/caixa"));
  const csv = actions.find(node => node.props.href.startsWith("/operador/painel/exportar"));
  assert.deepEqual(Object.fromEntries(new URL(csv.props.href, "https://test").searchParams), {
    periodo: "90", q: "Loja", ordem: "recebido", direcao: "asc",
  });
  assert.equal(nodes(tree, node => node.type === "input" && node.props.name === "desde")[0].props.defaultValue, "");
});
