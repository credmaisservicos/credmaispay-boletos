import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import ts from "typescript";
import { loadTs, loadTsTree } from "./_ts-module.mjs";
import { storeContactPhone } from "../src/lib/store/list-filters.ts";
import { operatorCan } from "../src/lib/operator/permissions.ts";
import * as customerEmail from "../src/lib/customer/email.ts";

const require = createRequire(import.meta.url);
const components = new Proxy({}, { get: (_, name) => name === "__esModule" ? true : String(name) });
function load(path, imports) {
  const js = ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} };
  new Function("require", "module", "exports", js)(name => {
    if (Object.hasOwn(imports, name)) return imports[name];
    if (name === "server-only") return {};
    if (name === "@/lib/customer/email") return customerEmail;
    if (name === "react/jsx-runtime" || name === "node:crypto") return require(name);
    if (name === "next/link") return { __esModule: true, default: "Link" };
    if (name === "lucide-react" || name.startsWith("@/components/") || name.startsWith("@/app/actions/")) return components;
    if (name === "./goal-form" || name === "./operator-reconciliation-actions") return components;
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
    "@/lib/operator/context": { requireOperator: async () => ({ membership: { operator_role: "admin" }, client: { from: () => chain({ data: [], error: null }), rpc: async (name, params) => { calls.push({ name, params }); return name === "operator_reconciliation_page" ? { data: { count: 225, page: 3, page_size: 100, items: [] }, error: null } : { data: [{ kind: "unknown_charge", item_count: 225, amount_cents: 22500 }], error: null }; } } }) },
    "@/lib/operator/permissions": { operatorCan: () => true }, "@/lib/ui/labels": labels,
    "@/lib/operator/reconciliation": { RECONCILIATION_KINDS: { unknown_charge: { label: "Unknown" } }, RECONCILIATION_KIND_KEYS: ["unknown_charge"], outcomeLabel: String, isReconciliationKind: kind => kind === "unknown_charge" },
  }).default;
  const tree = await page({ searchParams: Promise.resolve({ tipo: "unknown_charge", pagina: "3" }) });
  assert.ok(calls.some(call => call.name === "operator_reconciliation_page" && call.params.p_page === 3 && call.params.p_kind === "unknown_charge"));
  const pager = nodes(tree, node => node.type === "AdminPagination")[0];
  assert.ok(pager);
  assert.equal(pager.props.count, 225);
  assert.equal(pager.props.page, 3);
  assert.equal(new URL(pager.props.href(2), "https://test").searchParams.get("tipo"), "unknown_charge");
  assert.doesNotMatch(text(tree), /Nada a conferir/, "an empty page must not claim an empty queue when count is positive");
});
test("reconciliation review history keeps the exact reference and filters through pagination", async () => {
  const reference = "12345678-1234-4234-8234-123456789abc";
  const calls = [];
  const reviewQuery = new Proxy({}, {
    get: (_, key) => key === "then"
      ? resolve => resolve({ data: [], count: 201, error: null })
      : (...args) => { calls.push([key, ...args]); return reviewQuery; },
  });
  const page = load("../src/app/operador/conciliacao/page.tsx", {
    "@/lib/operator/context": { requireOperator: async () => ({
      membership: { operator_role: "admin" },
      client: {
        from: name => { assert.equal(name, "reconciliation_reviews"); return reviewQuery; },
        rpc: async name => { assert.equal(name, "operator_team"); return { data: [], error: null }; },
      },
    }) },
    "@/lib/operator/permissions": { operatorCan: () => true },
    "@/lib/ui/labels": labels,
    "@/components/billing/reconciliation-actions": { RESOLUTION_LABELS: { reprocessed: "Pagamento reprocessado" } },
    "@/lib/operator/reconciliation": { RECONCILIATION_KINDS: {}, RECONCILIATION_KIND_KEYS: [], isReconciliationKind: value => value === "payment_problem" },
  }).default;
  const tree = await page({ searchParams: Promise.resolve({ historico: "1", tipo: "payment_problem", ref: reference, situacao: "reabertas", resolucao: "reprocessed", de: "2026-11-01", pagina: "2" }) });
  assert.ok(calls.some(call => call.join("|") === `eq|ref|${reference}`));
  assert.ok(calls.some(call => call.join("|") === "eq|kind|payment"));
  assert.ok(calls.some(call => call.join("|") === "eq|resolution_type|reprocessed"));
  assert.ok(calls.some(call => call.join("|") === "not|reopened_at|is|"));
  assert.ok(calls.some(call => call.join("|") === "range|100|199"));
  const pager = nodes(tree, node => node.type === "AdminPagination")[0];
  const params = new URL(pager.props.href(3), "https://test").searchParams;
  assert.equal(params.get("referencia"), reference);
  assert.equal(params.get("natureza"), "payment");
  assert.equal(params.get("situacao"), "reabertas");
  assert.equal(params.get("de"), "2026-11-01");
  assert.equal(pager.props.count, 201);
});

test("financial audit CSV applies the exact reference and rejects unsupported focus", async () => {
  const eventLabels = { "boleto.corrected": "Boleto corrigido", "payout.retry_requested": "Reenvio", "reconciliation.reopened": "Reaberta" };
  const groups = { auditGroupTypes: () => ["payout.retry_requested", "reconciliation.reopened"], AUDIT_GROUPS: [{ key: "dinheiro" }], isAuditGroup: key => key === "dinheiro" };
  const scopes = load("../src/app/operador/auditoria/financial-scope.ts", {
    "@/lib/operator/audit-groups": groups,
    "@/lib/ui/labels": { AUDIT_EVENT_LABELS: eventLabels },
  });
  const calls = [];
  const query = new Proxy({}, {
    get: (_, key) => key === "then"
      ? resolve => resolve({ data: [], error: null })
      : (...args) => { calls.push([key, ...args]); return query; },
  });
  const { GET } = load("../src/app/operador/auditoria/exportar/route.ts", {
    "@/lib/auth/access": { getAccessContext: async () => ({ membership: { active: true, role: "operator", operator_role: "admin" }, client: { from: () => query } }) },
    "@/lib/operator/permissions": { operatorCan },
    "@/lib/csv": { csvDateTime: String },
    "@/lib/csv-batches": { auditedCsvBatchResponse: async (_client, _request, _scope, name, _header, batches) => {
      for await (const _page of batches) { /* Execute the query built by the route. */ }
      return new Response(name);
    } },
    "@/lib/queries/batch": { selectByIds: async () => ({ data: [] }) },
    "@/lib/ui/labels": { AUDIT_EVENT_LABELS: eventLabels },
    "@/lib/operator/audit-groups": groups,
    "../financial-scope": scopes,
  });
  const response = await GET(new Request("https://test/operador/auditoria/exportar?grupo=dinheiro&foco=conciliacao&referencia=evento_123"));
  assert.equal(await response.text(), "historico-financeiro.csv");
  assert.ok(calls.some(([filter, field, types]) => filter === "in" && field === "event_type" && types.length === 1 && types[0] === "reconciliation.reopened"));
  assert.ok(calls.some(([filter, expression]) => filter === "or" && expression.includes("details->>event_id.eq.evento_123")));
  calls.length = 0;
  assert.equal((await GET(new Request("https://test/operador/auditoria/exportar?foco=desconhecido"))).status, 400);
  assert.equal((await GET(new Request("https://test/operador/auditoria/exportar?foco=conciliacao&referencia=evento%2C123"))).status, 400);
  assert.equal(calls.length, 0);
});

test("audit download bounds each page and never audits a partial CSV", async () => {
  const csv = loadTs("src/lib/csv.ts");
  const stream = loadTs("src/lib/csv-batches.ts", { "@/lib/csv": csv });
  const request = new Request("https://test/operador/auditoria/exportar");
  const pages = [];
  const exports = [];
  let fail = false;
  const query = {
    select: () => query, order: () => query, lte: () => query,
    async range(start, end) {
      pages.push([start, end]);
      if (start === 1000 && fail) return { data: null, error: { code: "XX000" } };
      return { error: null, data: Array.from({ length: Math.min(10_051 - start, end - start + 1) }, (_, index) => ({
        created_at: "2026-10-01T12:00:00Z", event_type: "fixture.audit", actor_id: null,
        store_id: null, application_id: null, details: { number: start + index + 1 },
      })) };
    },
  };
  const client = { from: () => query, rpc: async (name, args) => { assert.equal(name, "record_data_export"); exports.push(args); return { data: true }; } };
  const { GET } = load("../src/app/operador/auditoria/exportar/route.ts", {
    "@/lib/auth/access": { getAccessContext: async () => ({ membership: { active: true, role: "operator", operator_role: "admin" }, client }) },
    "@/lib/operator/permissions": { operatorCan },
    "@/lib/csv": { ...csv, csvDateTime: String },
    "@/lib/csv-batches": stream,
    "@/lib/queries/batch": { selectByIds: async () => ({ data: [], error: null }) },
    "@/lib/ui/labels": { AUDIT_EVENT_LABELS: {} },
    "@/lib/operator/audit-groups": { isAuditGroup: () => false },
    "../financial-scope": { readAuditFinancialScope: () => null, readAuditReference: () => null },
  });
  const response = await GET(request);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-length"), null);
  const lines = (await response.text()).split("\r\n");
  assert.equal(lines.length, 10_001);
  assert.match(lines.at(-1), /10000/);
  assert.deepEqual(pages, Array.from({ length: 10 }, (_, index) => [index * 1000, index * 1000 + 999]));
  assert.equal(exports.length, 1);
  assert.equal(exports[0].p_row_count, 10_000);

  fail = true;
  exports.length = 0;
  const rejected = await GET(request);
  assert.equal(rejected.status, 500);
  assert.equal(rejected.headers.get("content-disposition"), null);
  assert.deepEqual(exports, []);
});

test("agenda groups phone channels and history, accepts local or +55 phones and keeps the contact form available", () => {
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
  const filtersModule = load("../src/lib/store/performance-filters.ts", {
    "@/lib/ui/search-params.mjs": { queryText: () => "" }, "@/lib/store/list-filters": { storeListPage: () => 1 }, "@/lib/ui/dates": {},
  });
  const page = load("../src/app/loja/desempenho/page.tsx", {
    "next/navigation": { redirect: path => { throw Error(path); } }, "@/lib/ui/labels": labels,
    "@/lib/store/performance-filters": filtersModule,
    "@/lib/store/context": { requireStore: async () => ({ user: { id: "owner" }, membership: { role: "store_admin" }, storeId: "store", client: {
      rpc: async name => ({ data: name === "store_team_performance" ? ["active", "inactive"].map(user_id => ({ user_id, email: user_id, role: "store_staff", applications: 1, approved: 1, rejected: 0, sales: 1, sales_cents: 100 })) : name === "store_insights" ? { goals: [] } : [{ user_id: "active", active: true, email: "active@test.invalid" }, { user_id: "inactive", active: false }], error: null }),
    } }) },
  }).default;
  const tree = await page({ searchParams: Promise.resolve({}) });
  assert.match(text(nodes(tree, node => node.props.id === "ranking")[0]), /inactive/);
  const goals = nodes(tree, node => node.props.id === "metas")[0];
  assert.ok(nodes(goals, node => node.type === "StoreGoalForm" && node.props.userId === "active").length);
  assert.equal(nodes(goals, node => node.type === "StoreGoalForm" && node.props.userId === "inactive").length, 0);
  assert.ok(nodes(tree, node => node.props.href === "/loja/desempenho/exportar?unidade=store").length);
});

test("store performance exports audited filtered results only in the explicit unit", async () => {
  const unit = "22222222-2222-4222-8222-222222222222";
  const calls = [];
  const filtersModule = load("../src/lib/store/performance-filters.ts", {
    "@/lib/ui/search-params.mjs": { queryText: (value) => value ?? "" }, "@/lib/store/list-filters": { storeListPage: () => 1 }, "@/lib/ui/dates": {},
  });
  const { GET } = load("../src/app/loja/desempenho/exportar/route.ts", {
    "@/lib/ui/labels": labels,
    "@/lib/store/active-unit.mjs": { parseUnitId: (value) => value === unit ? value : null },
    "@/lib/store/performance-filters": filtersModule,
    "@/lib/auth/access": { getAccessContext: async () => ({ unit: { needsChoice: false }, membership: { active: true, role: "store_admin", store_id: unit }, client: { rpc: async (name, args) => {
      calls.push(name);
      if (name === "store_billing_block") return { data: false };
      if (name === "store_reporting_team") return { data: [{ user_id: "linked", name: "Pessoa vinculada", email: "linked@example.invalid", active: true }] };
      assert.deepEqual(args, { p_from: "2026-11-01", p_to: "2026-11-10" });
      return { data: [{ user_id: "linked", email: "Pessoa vinculada", applications: 1, approved: 1, rejected: 0, sales: 1, sales_cents: 12000 },
        { user_id: "other", email: "Outra pessoa", applications: 1, approved: 0, rejected: 1, sales: 0, sales_cents: 0 }], count: 2 };
    } } }) },
    "@/lib/csv": { csvMoney: String, auditedCsvResponse: (_client, request, scope, _filename, _headers, rows) => {
      assert.equal(scope, "loja/desempenho");
      assert.equal(new URL(request.url).searchParams.get("de"), "2026-11-01");
      return Response.json(rows);
    } },
  });
  assert.equal((await GET(new Request("https://test.invalid/loja/desempenho/exportar?unidade=outro"))).status, 403);
  assert.deepEqual(calls, []);
  const result = await GET(new Request(`https://test.invalid/loja/desempenho/exportar?unidade=${unit}&q=linked`));
  assert.deepEqual(await result.json(), [["Pessoa vinculada", 1, 1, 0, 1, "12000"]]);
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
  const { previewRpc } = loadTsTree("src/lib/preview/rpc.ts", { "@/lib/customer/email": customerEmail, "@/lib/preview/fixtures": { PREVIEW_TABLES: { stores: [{ id: "a", name: "Same", active: true, slug: "a" }, { id: "b", name: "Same", active: true, slug: "b" }] } } });
  assert.deepEqual(previewRpc("operator_reconciliation_page", { p_page: 4 }, null).data, { count: 0, page: 1, page_size: 100, items: [] });
  assert.equal(previewRpc("operator_reconciliation_page", {}, "a"), null);
  assert.deepEqual(previewRpc("store_agenda_page", {}, "a").data.items, []);
  assert.equal(previewRpc("store_agenda_page", {}, null), null);
  const stores = previewRpc("operator_insights", { p_days: 30 }, null).data.by_store;
  assert.deepEqual(stores.map(store => store.store_id), ["a", "b"]);
  assert.equal(previewRpc("operator_insights", {}, "a"), null);
  assert.equal(previewRpc("save_store_agenda_contact", {}, "a"), null);
});
