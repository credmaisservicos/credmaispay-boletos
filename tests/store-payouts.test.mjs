import * as format from "../src/lib/format.ts";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import * as payoutCalendar from "../src/lib/store/payout-calendar.ts";
import ts from "typescript";
import { storeCan } from "../src/lib/store/permissions.ts";
import { operatorCan } from "../src/lib/operator/permissions.ts";
import * as documentRef from "../src/lib/security/document-ref.mjs";
import * as customerEmail from "../src/lib/customer/email.ts";
import { loadTsTree } from "./_ts-module.mjs";
const require = createRequire(import.meta.url);
function load(path, overrides = {}) {
  const js = ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  const module = { exports: {} };
  new Function("require", "module", "exports", js)(name => name === "server-only" ? {} : overrides[name] ?? require(name), module, module.exports);
  return module.exports;
}
const queryText = (value, limit = 100) => typeof value === "string" ? value.trim().slice(0, limit) : "";
const listFilters = load("../src/lib/store/list-filters.ts", { "../ui/search-params.mjs": { queryText } });
const { searchTerm } = load("../src/lib/queries/applications.ts", { "@/lib/queries/batch": {} });
const payouts = load("../src/lib/queries/payouts.ts", { "@/lib/queries/applications": { searchTerm }, "@/lib/security/document-ref.mjs": documentRef, "@/lib/store/list-filters": { storeFilterDay: value => value } });
const operator = load("../src/lib/operator/payouts.ts", { "@/lib/ui/search-params.mjs": { queryText }, "@/lib/queries/payouts": payouts, "@/lib/store/list-filters": { storeFilterDay: value => value } });
const payload = (overrides = {}) => ({ rows: [], count: 0, page: 1, amount_cents: 0, by_customer: [], ...overrides });
function database(result) {
  const calls = [];
  return { calls, from() { throw Error("No UUID lookup or IN query may be issued"); }, async rpc(name, args) {
    calls.push({ name, args });
    if (result) return result;
    const at = "2026-11-27T15:00:00Z";
    if (name !== "store_payout_statement_export") return { data: payload(), error: null };
    return { data: args.p_manifest ? { at, count: 0, amount_cents: 0, digest: createHash("sha256").digest("hex") } : { at, rows: [] }, error: null };
  } };
}

test("store search uses one RPC and never sends store/browser IDs or matching UUID lists", async () => {
  const client = database({ data: payload({ rows: Array.from({ length: 50 }, (_, i) => ({ id: `p-${i}` })), count: 1205, page: 21, amount_cents: 120500 }), error: null });
  const result = await payouts.loadStorePayoutPage(client, payouts.readPayoutFilters({ filtro: "concluidos", origem: "entrada", de: "2026-11-01", ate: "2026-11-10" }), 21, "Maria");
  assert.equal(result.count, 1205); assert.equal(result.rows.length, 50); assert.equal(result.page, 21); assert.equal(result.amount_cents, 120500);
  assert.equal(client.calls.length, 1); assert.equal(client.calls[0].name, "store_payout_statement");
  assert.deepEqual(client.calls[0].args, { p_page: 21, p_query: "Maria", p_statuses: ["completed"], p_source: "entry", p_from: "2026-11-01", p_to: "2026-11-10", p_basis: "geracao", p_late: false });
  assert.equal(JSON.stringify(client.calls[0].args).includes("sale_ids"), false);
});

test("approval and cancelled filters reach page and CSV with the existing RPC states", async () => {
  for (const [key, status] of [["aprovacao", "awaiting_approval"], ["cancelados", "cancelled"]]) {
    const client = database();
    const filters = payouts.readPayoutFilters({ filtro: key });
    assert.equal((await payouts.loadStorePayoutPage(client, filters, 1)).error, null);
    assert.equal((await payouts.loadStorePayouts(client, filters)).error, null);
    assert.deepEqual(client.calls.map((call) => call.args.p_statuses), [[status], [status], [status]]);
  }
});

test("RPC failure or malformed response is recoverable and never a successful empty/partial export", async () => {
  const failed = await payouts.loadStorePayoutPage(database({ data: null, error: { code: "42501", message: "denied" } }), payouts.readPayoutFilters({}), 1, "Maria");
  assert.equal(failed.error.code, "42501");
  const invalid = await payouts.loadStorePayouts(database({ data: payload({ count: 1205, rows: [{ id: "only-one" }] }), error: null }), payouts.readPayoutFilters({}), "Maria");
  assert.ok(invalid.error); assert.equal(invalid.rows.length, 0);
  const missing = await payouts.loadStorePayoutPage(database({ data: null, error: null }), payouts.readPayoutFilters({}), 1);
  assert.ok(missing.error);
});

test("CSV uses the same scalar search/status/date filters and explicit export mode", async () => {
  const client = database();
  await payouts.loadStorePayouts(client, payouts.readPayoutFilters({ filtro: "receber", origem: "acordo" }), "123.456");
  assert.deepEqual(client.calls[0].args.p_statuses, ["pending", "processing"]); assert.equal(client.calls[0].args.p_source, "agreement"); assert.equal(client.calls[0].name, "store_payout_statement_export");
  assert.equal(client.calls[0].args.p_manifest, false);
  assert.equal(client.calls[0].args.p_query, "123 456");
});

test("operator RPC keeps native operator scope, optional store filter, pending tab and CSV parity", async () => {
  const client = database({ data: payload({ page: 12, count: 1205 }), error: null });
  const filters = operator.readOperatorPayoutFilters({ filtro: "pendentes", loja: "11111111-1111-4111-8111-111111111111", de: "2026-11-01", q: "Maria" });
  await operator.loadOperatorPayoutPage(client, filters, 12);
  await operator.loadOperatorPayoutPage(client, filters, 1, true);
  assert.equal(client.calls[0].name, "operator_payout_page"); assert.equal(client.calls[0].args.p_store_id, filters.store); assert.deepEqual(client.calls[0].args.p_statuses, ["awaiting_approval", "pending"]);
  assert.deepEqual({ ...client.calls[0].args, p_page: 1, p_export: true }, client.calls[1].args);
});

test("the approved-to-send recut excludes advances that are still awaiting approval", async () => {
  const client = database();
  const filters = operator.readOperatorPayoutFilters({ filtro: "autorizadas" });
  await operator.loadOperatorPayoutPage(client, filters, 1);
  await operator.loadOperatorPayoutPage(client, filters, 1, true);
  assert.deepEqual(client.calls.map(({ args }) => args.p_statuses), [["pending"], ["pending"]]);
});

test("destinations for the approval page deduplicate units and keep only the masked suffix", async () => {
  const calls = [];
  const client = { async rpc(name, params) {
    calls.push([name, params.p_store_id]);
    return params.p_store_id === "unavailable" ? { error: new Error("offline"), data: null } : { error: null, data: [{ payout_destination: params.p_store_id === "short" ? "abc" : "private-destination-1234" }] };
  } };
  const result = await operator.loadAdvanceDestinations(client, [
    { store_id: "one", payout_method: "pix" }, { store_id: "one", payout_method: "pix" },
    { store_id: "none", payout_method: null },
    { store_id: "short", payout_method: "pix" }, { store_id: "unavailable", payout_method: "pix" },
  ]);
  assert.deepEqual(calls, [["store_payout_account", "one"], ["store_payout_account", "short"], ["store_payout_account", "unavailable"]]);
  assert.equal(result.get("one"), "••••1234");
  assert.equal(result.get("short"), "••••");
  assert.equal(result.get("unavailable"), null);
});

function storeExport(result, canFinance = true, blockedError = null) {
  const calls = [];
  const { GET } = load("../src/app/loja/repasses/exportar/route.ts", {
    "@/lib/auth/access": { getAccessContext: async () => ({ membership: { active: true, role: "store_admin", store_id: "native-store" }, client: { async rpc(name) { calls.push(name); return { data: name === "record_data_export", error: blockedError }; } } }) },
    "@/lib/store/permissions": { storeCan: () => canFinance },
    "@/lib/queries/payouts": { ...payouts, loadStorePayouts: async (_client, filters) => { calls.push(filters.term); return result; } },
    "@/lib/ui/labels": { payoutSourceLabel: load("../src/lib/ui/labels.ts", { "../format.ts": format }).payoutSourceLabel, PAYOUT_STATUS: { completed: { label: "Concluído" } } },
    "@/lib/csv": load("../src/lib/csv.ts"),
  });
  return { calls, run: () => GET(new Request("https://example.test/loja/repasses/exportar?q=Maria&store_id=foreign")) };
}
test("CSV denies seller and fails closed when a complete statement cannot be confirmed", async () => {
  const denied = storeExport({}, false); assert.equal((await denied.run()).status, 403); assert.equal(denied.calls.length, 0);
  const accessFailed = storeExport({}, true, { code: "XX000" }); assert.equal((await accessFailed.run()).status, 503); assert.equal(accessFailed.calls.length, 1);
  const incomplete = storeExport({ rows: [], error: { code: "INVALID_RESPONSE" } }); const response = await incomplete.run();
  assert.equal(response.status, 503); assert.equal(response.headers.get("content-disposition"), null);
  const failed = await storeExport({ rows: [], error: { code: "XX000" } }).run(); assert.equal(failed.status, 503);
});
test("store CSV retains exact columns, native customer labels and values from joined RPC rows", async () => {
  const response = await storeExport({ error: null, rows: [{ id: "p", sale_id: "s", customer_name: "Maria", protocol: "CP-1", source: "installment", installment_number: 3, gross_cents: 10000, commission_cents: 500, amount_cents: 9500, status: "completed", created_at: "2026-11-10T12:00:00Z", completed_at: "2026-11-10T13:00:00Z" }] }).run();
  assert.equal(response.status, 200); const body = await response.text();
  assert.match(body, /Cliente;Protocolo;Origem;Valor bruto/); assert.match(body, /Maria;CP-1;Parcela 3;100,00;5,00;95,00;Concluído/);
});

function nodes(tree, predicate) {
  if (Array.isArray(tree)) return tree.flatMap(node => nodes(node, predicate));
  if (!tree || typeof tree !== "object") return [];
  return [...(predicate(tree) ? [tree] : []), ...nodes(tree.props?.children, predicate)];
}
test("store page preserves filters after page ten and does not display false empty results on RPC failure", async () => {
  let fail = false;
  const components = new Proxy({}, { get: (_, name) => name === "__esModule" ? true : String(name) });
  const client = {
    from(table) {
      if (table === "stores") return { select() { return this; }, eq() { return this; }, maybeSingle: async () => ({ data: { parent_store_id: null }, error: null }) };
      assert.equal(table, "store_payouts");
      return {
        select() { return this; }, eq() { return this; }, neq() { return this; },
        gte() { return this; }, lt() { return this; }, in() { return this; }, order() { return this; },
        range: async () => ({ data: [], error: null }),
      };
    },
    rpc(name, args) {
      if (name === "store_payout_calendar") {
        assert.match(args.p_month, /^\d{4}-\d{2}-01$/);
        return Promise.resolve({ data: { landed: [], planning: [], undated_cents: 0 }, error: null });
      }
      if (name === "store_payout_credit_page") {
        assert.deepEqual(args, { p_day: "2020-11-10", p_page: 99 });
        return Promise.resolve({ data: { count: 12, cents: 1200, page: 2, rows: [
          { id: "11111111-1111-4111-8111-111111111111", amount_cents: 100, application_id: null, completed_at: "2020-11-10T13:00:00+00:00" },
          { id: "22222222-2222-4222-8222-222222222222", amount_cents: 100, application_id: null, completed_at: "2020-11-10T14:00:00+00:00" },
        ] }, error: null });
      }
      if (name === "store_payout_account") {
        assert.equal(args.p_store_id, "native-store");
        return { maybeSingle: async () => ({ data: { payout_method: "pix" }, error: null }) };
      }
      return Promise.resolve({ data: [], error: null });
    },
  };
  const dependencies = {
    "@/lib/ui/search-params.mjs": { queryText }, "@/lib/store/list-filters": listFilters, "next/link": { __esModule: true, default: "Link" }, "./repasses.css": {}, "@/lib/store/advance-progress.mjs": { INSTALLMENTS_NOTE: "", advanceProgress: () => ({ next: "", why: "" }) },
    "@/lib/ui/labels": { formatCents: String, formatDateTime: String, formatDay: String, STORE_PAYOUT_STATUS: {} },
    "@/lib/store/context": { requireStoreCan: async () => ({ storeId: "native-store", client, membership: { role: "store_admin" } }) },
    "@/lib/store/permissions": { storeCan },
    "@/lib/store/payout-calendar": payoutCalendar,
    "@/lib/queries/payouts": { ...payouts, loadStorePayoutPage: async (_client, _filters, page) => ({ ...payload({ page, count: 675, amount_cents: 12000 }), error: fail ? { code: "XX000" } : null }) },
  };
  dependencies["@/lib/store/load-payout-dashboard"] = load("../src/lib/store/load-payout-dashboard.ts", dependencies);
  const page = load("../src/app/loja/repasses/page.tsx", new Proxy(dependencies, {
    get(target, name) { return name === "lucide-react" || name.startsWith("@/components/") ? components : target[name]; },
  })).default;
  const tree = await page({ searchParams: Promise.resolve({ q: "Maria", filtro: "concluidos", origem: "entrada", pagina: "12" }) });
  assert.equal(nodes(tree, node => node.props?.className === "rp-cal-grid").length, 1);
  const pager = nodes(tree, node => node.type === "ListPagination")[0]; assert.equal(pager.props.count, 675); assert.equal(pager.props.page, 12);
  const next = new URL(pager.props.href(13), "https://example.test"); assert.equal(next.searchParams.get("q"), "Maria"); assert.equal(next.searchParams.get("filtro"), "concluidos"); assert.equal(next.searchParams.get("origem"), "entrada"); assert.equal(next.searchParams.get("pagina"), "13");
  const ref = documentRef.sealDocument("12345678901");
  const documentPage = await page({ searchParams: Promise.resolve({ ref }) });
  const fileLinks = nodes(documentPage, node => node.type === "a" && /\/loja\/repasses\/(exportar|ofx)\?/.test(node.props.href));
  assert.equal(fileLinks.length, 2);
  for (const item of fileLinks) {
    const url = new URL(item.props.href, "https://example.test");
    assert.equal(url.searchParams.get("ref"), ref);
    assert.equal(url.searchParams.has("q"), false);
  }
  const day = await page({ searchParams: Promise.resolve({ q: "Maria", credito: "2020-11-10", creditoPagina: "99" }) });
  const creditPager = nodes(day, node => node.type === "ListPagination" && node.props.label === "Páginas dos créditos do dia")[0];
  assert.equal(creditPager.props.count, 12);
  assert.equal(creditPager.props.page, 2);
  assert.equal(creditPager.props.pageSize, 10);
  assert.match(creditPager.props.href(1), /q=Maria.*credito=2020-11-10.*#credito$/);
  fail = true; const failed = await page({ searchParams: Promise.resolve({ q: "Maria" }) });
  assert.equal(nodes(failed, node => node.type === "ListPagination").length, 0); assert.equal(nodes(failed, node => node.type === "StoreResultSummary").length, 0);
  assert.ok(nodes(failed, node => node.type === "ErrorNote" && node.props.retry).length); assert.equal(nodes(failed, node => node.props?.className === "empty-state").length, 0);
});

test("operator CSV retains finance access, native context columns and rejects oversize instead of partial data", async () => {
  const row = { store_name: "Loja A", customer_name: "Maria", protocol: "CP-1", source: "entry", amount_cents: 9500, status: "completed", attempts: 2, last_error_code: null, provider_transfer_id: "native-transfer", created_at: "2026-11-10T12:00:00Z", completed_at: "2026-11-10T13:00:00Z" };
  let denied = false, oversized = false, loaded = 0;
  const { GET } = load("../src/app/operador/repasses/exportar/route.ts", {
    "@/lib/auth/access": { getAccessContext: async () => ({ membership: { active: true, role: "operator", operator_role: denied ? "analyst" : "finance" }, client: { rpc: async () => ({ data: true, error: null }) } }) },
    "@/lib/operator/permissions": { operatorCan },
    "@/lib/operator/payouts": { ...operator, loadOperatorPayoutPage: async (_client, filters, page, exportMode) => {
      loaded++; assert.equal(exportMode, true); assert.equal(page, 1); assert.equal(filters.q, "Maria");
      return oversized ? { rows: [], error: { code: "54000" } } : { rows: [row], error: null };
    } },
    "@/lib/csv": load("../src/lib/csv.ts"), "@/lib/ui/labels": { PAYOUT_STATUS: { completed: { label: "Concluído" } } },
  });
  const response = await GET(new Request("https://example.test/operador/repasses/exportar?q=Maria"));
  assert.equal(response.status, 200); const body = await response.text(); assert.match(body, /Loja A;Maria;CP-1;Entrada;95,00;Concluído;2;;native-transfer/);
  oversized = true; const failed = await GET(new Request("https://example.test/operador/repasses/exportar?q=Maria")); assert.equal(failed.status, 413); assert.equal(failed.headers.get("content-disposition"), null);
  denied = true; assert.equal((await GET(new Request("https://example.test/operador/repasses/exportar?q=Maria"))).status, 403); assert.equal(loaded, 2);
});

test("preview RPC search joins all 1205 matches before paging and shares exact export totals", () => {
  const customers = [{ id: "c", store_id: "own", full_name: "Maria", cpf: "12345678901" }, { id: "other", store_id: "other", full_name: "Maria", cpf: "12345678902" }];
  const applications = Array.from({ length: 1205 }, (_, i) => ({ id: `a${i}`, store_id: "own", customer_id: "c", protocol: `CP-${i}` }));
  applications.push({ id: "foreign", store_id: "other", customer_id: "other", protocol: "CP-foreign" });
  const sales = applications.map(app => ({ id: app.id, store_id: app.store_id, application_id: app.id }));
  const ledger = applications.map((app, i) => ({ id: String(i).padStart(4, "0"), store_id: app.store_id, sale_id: app.id, source: "entry", gross_cents: 1000, commission_cents: 50, amount_cents: 950, status: "pending", attempts: 0, created_at: "2026-11-10T12:00:00Z", provider_transfer_id: "operator-only" }));
  const { previewRpc } = loadTsTree("src/lib/preview/rpc.ts", { "@/lib/store/payout-calendar": payoutCalendar, "@/lib/customer/email": customerEmail, "@/lib/preview/fixtures": { PREVIEW_TABLES: { customers, applications, sales, store_payouts: ledger, stores: [{ id: "own", name: "Loja A", payout_method: "pix" }] } } });
  const page = previewRpc("store_payout_page", { p_page: 21, p_query: "Maria" }, "own").data;
  const csv = previewRpc("store_payout_page", { p_query: "Maria", p_export: true }, "own").data;
  assert.equal(page.count, 1205); assert.equal(page.rows.length, 50); assert.equal(csv.rows.length, 1205); assert.equal(page.amount_cents, 1144750); assert.equal(csv.amount_cents, page.amount_cents);
  assert.equal(page.by_customer[0].payout_count, 1205); assert.ok(csv.rows.every(row => row.store_id === "own" && !Object.hasOwn(row, "provider_transfer_id")));
  assert.equal(previewRpc("store_payout_page", { p_query: "12345678901" }, "own").data.count, 1205);
  assert.equal(previewRpc("store_payout_page", { p_query: "CP-1204" }, "own").data.count, 1);
  const op = previewRpc("operator_payout_page", { p_query: "Maria", p_statuses: ["pending"] }, null).data;
  assert.equal(op.count, 1206); assert.equal(op.rows.length, 100); assert.equal(op.rows[0].id, "0000"); assert.equal(op.rows[0].provider_transfer_id, "operator-only");
  assert.equal(previewRpc("operator_payout_page", { p_query: "Maria", p_store_id: "own" }, null).data.count, 1205);
});

test("advances to approve are paged by the server: item 201+ stays reachable even with 200 old ones lacking a payout account", async () => {
  const stores = [{ id: "blocked", name: "Sem conta", payout_method: null }, { id: "ok", name: "Com conta", payout_method: "pix" }];
  const ledger = Array.from({ length: 205 }, (_, i) => ({ id: `p${String(i + 1).padStart(3, "0")}`, store_id: i < 200 ? "blocked" : "ok", sale_id: `s${i + 1}`, source: "advance", status: "awaiting_approval",
    amount_cents: 950, gross_cents: 1000, commission_cents: 50, created_at: new Date(Date.UTC(2026, 10, 1, 12, i)).toISOString() }));
  ledger.push({ id: "done", store_id: "ok", sale_id: "sx", source: "advance", status: "pending", amount_cents: 1, gross_cents: 1, commission_cents: 0, created_at: "2026-11-01T00:00:00Z" });
  const sales = ledger.map((row, i) => ({ id: row.sale_id, store_id: row.store_id, application_id: `a${i}` }));
  const { previewRpc } = loadTsTree("src/lib/preview/rpc.ts", { "@/lib/store/payout-calendar": payoutCalendar, "@/lib/customer/email": customerEmail, "@/lib/preview/fixtures": { PREVIEW_TABLES: { store_payouts: ledger, sales, stores } } });
  const client = { async rpc(name, args) { const data = previewRpc(name, args, null); return { data: data?.data ?? data, error: null }; } };
  const first = await operator.loadAdvanceQueue(client, 1);
  assert.equal(first.error, null); assert.equal(first.count, 205); assert.equal(first.amount_cents, 205 * 950); assert.equal(first.gross_cents, 205000); assert.equal(first.commission_cents, 205 * 50);
  assert.equal(first.rows.length, 6); assert.equal(first.rows[0].id, "p001"); assert.equal(first.oldest_at, ledger[0].created_at);
  const seen = new Set();
  for (let page = 1; page <= 35; page++) for (const row of (await operator.loadAdvanceQueue(client, page)).rows) seen.add(row.id);
  assert.equal(seen.size, 205); assert.ok(seen.has("p201") && seen.has("p205"));
  const last = await operator.loadAdvanceQueue(client, 1000000);
  assert.equal(last.page, 35); assert.deepEqual(last.rows.map(row => row.id), ["p205"]); assert.equal(last.rows[0].payout_method, "pix"); assert.equal(last.rows[0].application_id, "a204");
  const broken = await operator.loadAdvanceQueue({ async rpc() { return { data: { rows: [], count: 3 }, error: null }; } }, 1);
  assert.ok(broken.error);
});
