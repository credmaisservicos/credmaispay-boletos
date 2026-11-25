import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import ts from "typescript";
import { storeSaleStep } from "../src/lib/workflow/store-sale.ts";
import { storeCan } from "../src/lib/store/permissions.ts";
import { storeSetupProgress } from "../src/lib/store/setup-progress.mjs";
import * as listFilters from "../src/lib/store/list-filters.ts";
import * as listReturn from "../src/lib/store/application-list-return.ts";
import * as documentRef from "../src/lib/security/document-ref.mjs";

const require = createRequire(import.meta.url);
const today = "2026-11-06";
// Components render as their names; `applicationTone` (store status helper) and the `load*` preloaders are the plain functions the pages call.
const components = new Proxy({}, { get: (_, name) => name === "__esModule" ? true : name === "applicationTone" ? () => "neutral" : String(name).startsWith("load") ? async () => ({ data: null, error: null }) : String(name) });

// Execute the actual server page with deterministic data at its imported I/O boundaries.
function loadPage(path, overrides) {
  const source = readFileSync(new URL(path, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
  });
  const compiled = { exports: {} };
  const dependencies = {
    "@/lib/workflow/store-sale": { storeSaleStep },
    "@/lib/store/permissions": { storeCan },
    "@/lib/store/setup-progress.mjs": { storeSetupProgress },
    "@/lib/store/list-filters": listFilters,
    "@/lib/store/application-list-return": listReturn,
    "@/lib/ui/search-params.mjs": { queryText: listFilters.storeQueryText },
    "@/lib/security/document-ref.mjs": documentRef,
    "@/lib/ui/labels": { todayInBrazil: () => today, formatCents: String, formatDateTime: String, formatDay: String, APPLICATION_STATUS_LABELS: {}, STORE_PAYOUT_STATUS: {} },
    "@/lib/ui/masks": { hideCpf: String },
    "@/lib/ui/dates": { addDays: () => "2026-10-31" },
    "@/lib/billing/payment-terms": { PAYMENT_FREQUENCY_LABELS: { monthly: "Mensal" } },
    ...overrides,
  };
  new Function("require", "module", "exports", outputText)((name) => {
    if (name.endsWith(".css")) return {};
    if (name === "react/jsx-runtime") return require(name);
    if (Object.hasOwn(dependencies, name)) return dependencies[name];
    if (name === "next/link") return { __esModule: true, default: "Link" };
    if (name === "lucide-react" || name.startsWith("@/components/") || name.startsWith("@/app/actions/")) return components;
    throw new Error(`Unexpected import: ${name}`);
  }, compiled, compiled.exports);
  return compiled.exports.default;
}

function nodes(tree, predicate) {
  if (Array.isArray(tree)) return tree.flatMap((node) => nodes(node, predicate));
  if (!tree || typeof tree !== "object") return [];
  return [...(predicate(tree) ? [tree] : []), ...nodes(tree.props?.children, predicate)];
}

function applications() {
  const rows = Array.from({ length: 120 }, (_, index) => ({
    id: `application-${index}`, customer_id: `customer-${index}`, protocol: `CP-${index}`, store_id: "store-1", created_by: index % 2 ? "other-user" : "user-1",
    status: "sale_completed", created_at: new Date(Date.UTC(2026, 10, 1, 0, index)).toISOString(),
    proposed_sale_amount_cents: 10000 + index, proposed_installment_count: 2, proposed_installment_cents: 5000,
    proposed_payment_frequency: "monthly", customer_waiting: false,
  }));
  rows.push(...["approved", "approved", "submitted"].map((status, index) => ({ ...rows[index], id: `special-${index}`, protocol: `SPECIAL-${index}`, status, customer_waiting: index === 2 })));
  return {
    rows,
    customers: new Map(rows.map((row) => [row.customer_id, `Cliente ${row.customer_id}`])),
    customerCpfs: new Map(), stores: new Map(), error: null,
  };
}

function applicationPage(result = applications(), { onLoad, onMembers, onPhone, onValidity } = {}) {
  const selected = [];
  const page = loadPage("../src/app/loja/solicitacoes/page.tsx", {
    "@/lib/store/context": { requireStore: async () => ({ client: {
      rpc: async () => { await onMembers?.(); return { data: [{ user_id: "other-user", email: "outro@example.test" }] }; },
      from: (table) => table === "store_saved_filters"
        ? { select() { return this; }, eq() { return this; }, order() { return this; }, async limit() { return { data: [], error: null }; } }
        : { select() { return this; }, like() { return this; }, async limit() { await onPhone?.(); return { data: [{ id: "customer-0" }] }; } },
    }, storeId: "store-1", user: { id: "user-1" }, membership: { role: "store_admin" } }) },
    "@/lib/queries/applications": {
      loadApplicationRows: async () => { await onLoad?.(); return result; },
      loadApprovalValidity: async () => { await onValidity?.(); return new Map([["special-0", "2026-11-10"], ["special-1", "2026-11-05"]]); },
    },
    "@/lib/queries/batch": { selectByIds: async (_client, table, _columns, ids) => {
      selected.push({ table, ids: [...ids] });
      return { data: table === "sales"
        ? ids.map((id) => ({ id: `sale-${id}`, application_id: id, status: "active", entry_cents: 100, entry_status: "paid", entry_charge_method: null }))
        : ids.map((id) => ({ sale_id: id, status: Number(id.split("-").at(-1)) % 2 === 0 ? "pending" : "accepted" })), error: null };
    } },
  });
  return { render: async (params = {}) => page({ searchParams: Promise.resolve(params) }), selected };
}

const renderedRows = (tree) => nodes(tree, (node) => node.type === "tbody").flatMap((tbody) => tbody.props.children);
const rowIds = (tree) => renderedRows(tree).map((row) => row.key);
const statusSelect = (tree) => nodes(tree, (node) => node.type === "select" && node.props.id === "store-status")[0];
const statusCount = (tree, key) => {
  const option = nodes(statusSelect(tree), (node) => node.type === "option" && node.props.value === key)[0];
  return Number(option.props.children[1]?.match(/\((\d+)\)/)?.[1]);
};

test("repeated search parameters cannot break the application list", async () => {
  const { render } = applicationPage();
  assert.equal(rowIds(await render({ q: ["um", "dois"] })).length, 50);
});

test("an inherited object key is not an application status", async () => {
  const { render } = applicationPage();
  const tree = await render({ filtro: "__proto__" });
  assert.equal(statusSelect(tree).props.defaultValue, "todas");
});

test("application page hydrates only the 50 displayed rows and keeps global status counts", async () => {
  const { render, selected } = applicationPage();
  const tree = await render({ filtro: "vendidas", pagina: "2" });
  const expected = Array.from({ length: 50 }, (_, index) => `application-${69 - index}`);
  assert.deepEqual(rowIds(tree), expected);
  assert.deepEqual(selected.find((call) => call.table === "sales").ids, expected);
  assert.equal(selected.find((call) => call.table === "sale_contracts").ids.length, 50);
  assert.deepEqual(["todas", "acao", "documentos", "aprovadas", "andamento", "rascunhos", "vendidas"].map((key) => [key, statusCount(tree, key)]), [["todas", 123], ["acao", 1], ["documentos", 0], ["aprovadas", 1], ["andamento", 1], ["rascunhos", 0], ["vendidas", 120]]);
  assert.ok(nodes(tree, (node) => node.type === "a" && node.props.href?.includes("/exportar?filtro=vendidas")).length);
});

test("the existing action filter still finds approved requests awaiting sale", async () => {
  const { render } = applicationPage();
  assert.deepEqual(rowIds(await render({ filtro: "acao" })), ["special-0"]);
});

test("pending contracts link directly to the acceptance step with the original list filters", async () => {
  const { render } = applicationPage();
  const tree = await render({ filtro: "vendidas", pagina: "2" });
  const accept = nodes(tree, (node) => typeof node.props.href === "string" && node.props.href.endsWith("#contrato"));
  assert.ok(accept.length > 0);
  assert.ok(accept.every((node) => node.props.href.includes("/venda?") && node.props.href.includes("voltar=")));
  assert.ok(accept.some((node) => node.props.href.includes("application-60/")));
  assert.ok(accept.every((node) => !node.props.href.includes("application-61/")));
});

test("contract filter checks all candidate sales before paging, with unchanged totals", async () => {
  const { render, selected } = applicationPage();
  const tree = await render({ filtro: "contrato", pagina: "2" });
  assert.deepEqual(rowIds(tree), Array.from({ length: 10 }, (_, index) => `application-${18 - index * 2}`));
  assert.equal(selected.find((call) => call.table === "sales").ids.length, 120);
  assert.equal(statusCount(tree, "vendidas"), 120);
});

test("expiry, owner, waiting, period, amount, sorting and phone filters preserve results", async () => {
  const expired = applicationPage();
  assert.deepEqual(rowIds(await expired.render({ filtro: "expiradas" })), ["special-1"]);
  assert.equal(expired.selected.find((call) => call.table === "sales").ids.length, 0);
  const filtered = applicationPage();
  assert.deepEqual(rowIds(await filtered.render({ quem: "eu", ordem: "valor", de: "2026-10-31", ate: "2026-11-01", min: "101,15", max: "101,19" })), ["application-118", "application-116"]);
  const waiting = applicationPage();
  assert.deepEqual(rowIds(await waiting.render({ loja: "1" })), ["special-2"]);
  const phone = applicationPage();
  assert.deepEqual(new Set(rowIds(await phone.render({ q: "99998888" }))), new Set(["application-0", "special-0"]));
});

test("the request preview opens only for a row of the current list and keeps the filters in its links", async () => {
  const { render } = applicationPage();
  const tree = await render({ filtro: "vendidas", pagina: "2", ver: "application-60" });
  const [drawer] = nodes(tree, (node) => node.type === "PreviewDrawer");
  assert.equal(drawer.props.id, "application-60");
  assert.equal(drawer.props.closeHref, "/loja/solicitacoes?filtro=vendidas&pagina=2");
  assert.ok(nodes(drawer, (node) => node.type === "Link" && node.props.href === "/loja/solicitacoes/application-60?voltar=filtro%3Dvendidas%26pagina%3D2").length);
  const row = renderedRows(tree).find((item) => item.key === "application-60");
  assert.equal(row.props["data-preview"], "/loja/solicitacoes?filtro=vendidas&pagina=2&ver=application-60");
  for (const ver of ["outra-loja", ["application-60", "x"]]) assert.equal(nodes(await render({ filtro: "vendidas", ver }), (node) => node.type === "PreviewDrawer").length, 0);
  // A request outside the current filter is not previewed (approved row while viewing only sold ones).
  assert.equal(nodes(await render({ filtro: "vendidas", ver: "special-0" }), (node) => node.type === "PreviewDrawer").length, 0);
});

test("independent member and phone reads start before applications finish; validity does not wait for members", async () => {
  const events = [];
  const { render } = applicationPage(applications(), {
    onLoad: async () => { await new Promise((resolve) => setImmediate(resolve)); events.push("applications done"); },
    onMembers: async () => { events.push("members start"); await new Promise((resolve) => setImmediate(() => setImmediate(resolve))); events.push("members done"); },
    onPhone: () => events.push("phone start"),
    onValidity: () => events.push("validity start"),
  });
  await render({ q: "99998888" });
  assert.ok(events.indexOf("members start") < events.indexOf("applications done"), events.join(", "));
  assert.ok(events.indexOf("phone start") < events.indexOf("applications done"), events.join(", "));
  assert.ok(events.indexOf("validity start") < events.indexOf("members done"), events.join(", "));
});

test("home omits financial reads for sellers and keeps them for financial profiles", async () => {
  for (const staffProfile of ["vendedor", "caixa", "gerente"]) {
    const reads = [];
    const client = {
      from(table) {
        const query = new Proxy({}, { get: (_, key) => key === "then"
          ? (resolve) => { reads.push(table); resolve({ data: null, count: 0, error: null }); }
          : () => query });
        return query;
      },
      async rpc(name) { reads.push(name); return { data: null, error: null }; },
    };
    const empty = { rows: [], customers: new Map(), error: null };
    const page = loadPage("../src/app/loja/page.tsx", {
      "@/lib/store/context": { requireStore: async () => ({ client, storeId: "store-1", user: { id: "user-1" }, membership: { role: "store_staff", staff_profile: staffProfile } }), loadStoreFirstName: async () => "" },
      "@/lib/queries/applications": { loadApplicationRows: async () => empty, loadApprovalValidity: async () => new Map() },
      "@/lib/queries/billing": { loadSaleContexts: async () => new Map() },
    });
    const tree = await page({ searchParams: Promise.resolve({}) });
    const seesMoney = staffProfile !== "vendedor";
    assert.equal(reads.includes("payout_summary"), seesMoney, staffProfile);
    assert.equal(reads.includes("store_payouts"), seesMoney, staffProfile);
    assert.ok(reads.includes("store_home_summary"));
    assert.ok(reads.includes("store_fees"));
    // Admin-only reads (goal gauge, NPS survey, first steps) never run for staff.
    for (const adminOnly of ["store_insights", "store_nps", "store_products"]) assert.equal(reads.includes(adminOnly), false, `${staffProfile}: ${adminOnly}`);
    assert.equal(nodes(tree, (node) => node.type === "section" && node.props?.["aria-labelledby"] === "store-recent-payouts").length, Number(seesMoney));
  }
});

test("home highlights only an open counter request and keeps monthly sales before recent activity", async () => {
  const client = {
    from() { const query = new Proxy({}, { get: (_, key) => key === "then" ? resolve => resolve({ data: null, count: 0, error: null }) : () => query }); return query; },
    rpc: async () => ({ data: null, error: null }),
  };
  const rows = applications().rows.slice(0, 3).map((row, index) => ({ ...row, customer_waiting: true, status: index === 1 ? "submitted" : "sale_completed" }));
  const page = loadPage("../src/app/loja/page.tsx", {
    "@/lib/store/context": { requireStore: async () => ({ client, storeId: "store-1", user: { id: "user-1" }, membership: { role: "store_staff", staff_profile: "vendedor" } }), loadStoreFirstName: async () => "" },
    "@/lib/queries/applications": { loadApplicationRows: async () => ({ ...applications(), rows }), loadApprovalValidity: async () => new Map() },
    "@/lib/queries/billing": { loadSaleContexts: async () => new Map() },
  });
  const tree = await page({ searchParams: Promise.resolve({}) });
  const counter = nodes(tree, node => String(node.props?.className ?? "").split(" ").includes("store-counter-focus"))[0];
  assert.ok(counter);
  assert.equal(nodes(counter, node => node.type === "Link")[0].props.href, `/loja/solicitacoes/${rows[1].id}`);
  const sections = nodes(tree, node => node.type === "section");
  assert.ok(sections.findIndex(node => node.props.id === "resultados") < sections.findIndex(node => node.props["aria-labelledby"] === "store-recent-applications"));
  assert.equal(nodes(tree, node => node.props?.className === "store-dashboard-sections").length, 0);
});
