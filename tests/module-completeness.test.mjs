import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import ts from "typescript";
import { storeContactPhone } from "../src/lib/store/list-filters.ts";

const require = createRequire(import.meta.url);
const components = new Proxy({}, { get: (_, name) => name === "__esModule" ? true : String(name) });
function load(path, imports) {
  const js = ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} };
  new Function("require", "module", "exports", js)(name => {
    if (Object.hasOwn(imports, name)) return imports[name];
    if (name === "server-only") return {};
    if (name === "react/jsx-runtime" || name === "node:crypto") return require(name);
    if (name === "next/link") return { __esModule: true, default: "Link" };
    if (name === "lucide-react" || name.startsWith("@/components/") || name.startsWith("@/app/actions/")) return components;
    if (name === "./goal-form") return components;
    if (name.endsWith(".css")) return {};
    if (name === "@/lib/operator/finance-view") return load("../src/lib/operator/finance-view.ts", {});
    throw Error(`Unexpected import ${name}`);
  }, module, module.exports);
  return module.exports;
}
function nodes(tree, predicate) {
  if (Array.isArray(tree)) return tree.flatMap(item => nodes(item, predicate));
  if (!tree || typeof tree !== "object") return [];
  return [...(predicate(tree) ? [tree] : []), ...nodes(tree.props?.children, predicate)];
}
const text = tree => Array.isArray(tree) ? tree.map(text).join(" ") : tree && typeof tree === "object" ? text(tree.props?.children) : String(tree ?? "");
const labels = { formatCents: String, formatDateTime: String, formatDay: String, formatMonth: String, todayInBrazil: () => "2026-11-10" };
function chain(result) { return new Proxy({}, { get: (_, key) => key === "then" ? resolve => resolve(result) : () => chain(result) }); }
test("reconciliation uses a database page and its filtered total, including the last page", async () => {
  const calls = [];
  const page = load("../src/app/operador/conciliacao/page.tsx", {
    "@/lib/operator/context": { requireOperator: async () => ({ membership: { operator_role: "admin" }, client: { rpc: async (name, params) => { calls.push({ name, params }); return name === "operator_reconciliation_page" ? { data: { count: 225, page: 3, page_size: 100, items: [] }, error: null } : { data: [{ kind: "unknown_charge", item_count: 225, amount_cents: 22500 }], error: null }; } } }) },
    "@/lib/operator/permissions": { operatorCan: () => true }, "@/lib/ui/labels": labels,
    "@/lib/operator/reconciliation": { RECONCILIATION_KINDS: { unknown_charge: { label: "Unknown" } }, RECONCILIATION_KIND_KEYS: ["unknown_charge"], outcomeLabel: String, isReconciliationKind: kind => kind === "unknown_charge" },
  }).default;
  const tree = await page({ searchParams: Promise.resolve({ tipo: "unknown_charge", pagina: "3" }) });
  assert.ok(calls.some(call => call.name === "operator_reconciliation_page" && call.params.p_page === 3 && call.params.p_kind === "unknown_charge"));
  const pager = nodes(tree, node => node.type === "ListPagination")[0];
  assert.ok(pager);
  assert.equal(pager.props.count, 225);
  assert.equal(pager.props.page, 3);
  assert.equal(new URL(pager.props.href(2), "https://test").searchParams.get("tipo"), "unknown_charge");
  assert.doesNotMatch(text(tree), /Nada a conferir/, "an empty page must not claim an empty queue when count is positive");
});
test("agenda groups phone channels and history while keeping the contact form available", () => {
  const { AgendaContact } = load("../src/components/store/agenda-contact.tsx", { "@/lib/store/list-filters": { storeContactPhone } });
  for (const phone of ["(11) 90000-0001", "+55 11 90000-0001"]) {
    const tree = AgendaContact({ item: { kind: "interest", source_id: "id", version: "v", due_on: null, phone }, today: "2026-11-10", filters: { page: 1, query: "", kind: "", period: "open" } });
    const menu = nodes(tree, node => node.type === "ActionMenu")[0];
    assert.ok(menu);
    assert.equal(nodes(tree, node => node.type === "ModalAction")[0].props.label, "Registrar contato");
    const links = nodes(menu, node => node.type === "a");
    assert.ok(links.some(link => link.props.href === "tel:+5511900000001"));
    assert.ok(links.some(link => link.props.href === "https://wa.me/5511900000001"));
  }
  const history = { type: "Link", props: { href: "/loja/agenda?historico=id#contatos" } };
  const expiry = AgendaContact({ item: { kind: "quotation_expiry", source_id: "id", version: "v", due_on: "2026-11-11" }, today: "2026-11-10", filters: { page: 1, query: "", kind: "", period: "open" }, children: history });
  assert.equal(nodes(expiry, node => node.type === "ModalAction")[0].props.label, "Atualizar validade");
  assert.ok(nodes(expiry, node => node.type === "input" && node.props.name === "next_on" && node.props.required).length);
  const extra = nodes(expiry, node => node.type === "ActionMenu")[0];
  assert.equal(extra.props.children[1], history);
  for (const phone of [null, "", "javascript:alert(1)", "00000000000"]) {
    const tree = AgendaContact({ item: { kind: "interest", source_id: "id", version: "v", due_on: null, phone }, today: "2026-11-10", filters: { page: 1, query: "", kind: "", period: "open" } });
    assert.equal(nodes(tree, node => node.type === "a").length, 0);
  }
});
test("inactive sellers stay in ranking but cannot be chosen for a new monthly goal", async () => {
  const page = load("../src/app/loja/desempenho/page.tsx", {
    "next/navigation": { redirect: path => { throw Error(path); } }, "@/lib/ui/labels": labels,
    "@/lib/store/performance-filters": { PERFORMANCE_PERIODS: [], PERFORMANCE_SORTS: [], readPerformanceFilters: () => ({ period: "mes", sort: "valor", term: "", page: 1 }), performanceHref: () => "/loja/desempenho" },
    "@/lib/store/context": { requireStore: async () => ({ user: { id: "owner" }, membership: { role: "store_admin" }, storeId: "store", client: {
      from: () => chain({ data: [{ user_id: "active" }], error: null }),
      rpc: async name => ({ data: name === "store_team_performance" ? ["active", "inactive"].map(user_id => ({ user_id, email: user_id, role: "store_staff", applications: 1, approved: 1, rejected: 0, sales: 1, sales_cents: 100 })) : name === "store_insights" ? { goals: [] } : [], error: null }),
    } }) },
  }).default;
  const tree = await page({ searchParams: Promise.resolve({}) });
  assert.match(text(nodes(tree, node => node.props.id === "ranking")[0]), /inactive/);
  const goals = nodes(tree, node => node.props.id === "metas")[0];
  assert.ok(nodes(goals, node => node.type === "StoreGoalForm" && node.props.userId === "active").length);
  assert.equal(nodes(goals, node => node.type === "StoreGoalForm" && node.props.userId === "inactive").length, 0);
});
test("migration keeps authorized sources and explicit privileges for pagination and phone data", () => {
  const sql = readFileSync(new URL("../supabase/migrations/202611100147_module_completeness.sql", import.meta.url), "utf8");
  assert.match(sql, /operator_reconciliation_page/);
  assert.match(sql, /private\.is_operator\(\)/);
  assert.match(sql, /private\.reconciliation_items\(\)/);
  assert.match(sql, /happened_at desc nulls last,\s*(?:x\.)?kind,\s*(?:x\.)?ref/);
  assert.match(sql, /'store_id', st\.id/);
  assert.match(sql, /private\.store_modules_access\(\)/);
  assert.match(sql, /private\.crm_can_customer\(c\.id\)/);
  assert.match(sql, /c\.phone/);
  assert.match(sql, /revoke all on function public\.operator_reconciliation_page\(text,integer\) from public,anon/);
  assert.match(sql, /grant execute on function public\.operator_reconciliation_page\(text,integer\) to authenticated/);
});
test("read-only preview supplies the new page contracts and denies cross-panel calls", () => {
  const { previewRpc } = load("../src/lib/preview/rpc.ts", { "@/lib/preview/fixtures": { PREVIEW_TABLES: { stores: [{ id: "a", name: "Same", active: true, slug: "a" }, { id: "b", name: "Same", active: true, slug: "b" }] } } });
  assert.deepEqual(previewRpc("operator_reconciliation_page", { p_page: 4 }, null).data, { count: 0, page: 1, page_size: 100, items: [] });
  assert.equal(previewRpc("operator_reconciliation_page", {}, "a"), null);
  assert.deepEqual(previewRpc("store_agenda_page", {}, "a").data.items, []);
  assert.equal(previewRpc("store_agenda_page", {}, null), null);
  const stores = previewRpc("operator_insights", { p_days: 30 }, null).data.by_store;
  assert.deepEqual(stores.map(store => store.store_id), ["a", "b"]);
  assert.equal(previewRpc("operator_insights", {}, "a"), null);
  assert.equal(previewRpc("save_store_agenda_contact", {}, "a"), null);
});
