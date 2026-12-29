import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import ts from "typescript";
import { readFileSync } from "node:fs";
import { storeApplicationStep, storeSaleStep } from "../src/lib/workflow/store-sale.ts";
import { storeCan } from "../src/lib/store/permissions.ts";
import { storeSetupProgress } from "../src/lib/store/setup-progress.mjs";
import * as listFilters from "../src/lib/store/list-filters.ts";
import * as listReturn from "../src/lib/store/application-list-return.ts";
import * as documentRef from "../src/lib/security/document-ref.mjs";
import { readSource } from "./_source.mjs";

const require = createRequire(import.meta.url);
const today = "2026-11-06";
// Components render as their names; `applicationTone` (store status helper) and the `load*` preloaders are the plain functions the pages call.
const components = new Proxy({}, { get: (_, name) => name === "__esModule" ? true : name === "applicationTone" ? () => "neutral" : String(name).startsWith("load") ? async () => ({ data: null, error: null }) : String(name) });

// Execute the actual server page with deterministic data at its imported I/O boundaries.
function loadModule(path, overrides) {
  const source = readFileSync(new URL(path, import.meta.url), "utf8"); // raw: compiled
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
  });
  const compiled = { exports: {} };
  const dependencies = {
    "server-only": {},
    "@/lib/workflow/store-sale": { storeApplicationStep, storeSaleStep },
    "@/lib/store/permissions": { storeCan },
    "@/lib/store/setup-progress.mjs": { storeSetupProgress },
    "@/lib/store/list-filters": listFilters,
    "@/lib/store/application-list-return": listReturn,
    "@/lib/ui/search-params.mjs": { queryText: listFilters.storeQueryText },
    "@/lib/security/document-ref.mjs": documentRef,
    "@/lib/ui/labels": { todayInBrazil: () => today, formatCents: String, formatDateTime: String, formatDay: String, APPLICATION_STATUS_LABELS: {}, STORE_APPLICATION_STATUS_LABELS: {}, applicationStatusClass: () => "status-review", STORE_PAYOUT_STATUS: {} },
    "@/lib/ui/masks": { hideCpf: String },
    "@/lib/ui/dates": { addDays: () => "2026-10-31" },
    "@/lib/billing/payment-terms": { PAYMENT_FREQUENCY_LABELS: { monthly: "Mensal" } },
    "@/lib/preview/client": { isPreviewMode: async () => false },
    ...overrides,
  };
  new Function("require", "module", "exports", outputText)((name) => {
    if (name.endsWith(".css")) return {};
    if (name === "react/jsx-runtime") return require(name);
    if (Object.hasOwn(dependencies, name)) return dependencies[name];
    if (name === "next/link") return { __esModule: true, default: "Link" };
    if (name === "./overview-priorities" || name === "lucide-react" || name.startsWith("@/components/") || name.startsWith("@/app/actions/")) return components;
    throw new Error(`Unexpected import: ${name}`);
  }, compiled, compiled.exports);
  return compiled.exports;
}
const loadPage = (path, overrides) => loadModule(path, path === "../src/app/loja/page.tsx" ? {
  ...overrides, "@/lib/store/load-home": loadModule("../src/lib/store/load-home.ts", overrides),
} : overrides).default;

test("store home remembers a folded card per account and unit", () => {
  const values = new Map();
  const node = { open: false };
  const { StoreHomeFold } = loadModule("../src/components/store/home-fold.tsx", {
    react: { useRef: () => ({ current: node }), useEffect: (effect) => effect() },
  });
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (key) => values.get(key), setItem: (key, value) => values.set(key, value) } });
  try {
    const show = (owner) => StoreHomeFold({ preference: `home:${owner}:notices`, children: "Avisos" });
    show("account-a:unit-a").props.onToggle({ currentTarget: { open: true } });
    show("account-a:unit-b");
    assert.equal(node.open, false);
    show("account-a:unit-a");
    assert.equal(node.open, true);
  } finally {
    if (descriptor) Object.defineProperty(globalThis, "localStorage", descriptor);
    else delete globalThis.localStorage;
  }
});

test("store TV uses the exact valid-approval count and displays unavailable on failure", async () => {
  let unavailable = false;
  const rpc = [];
  const TvPage = loadPage("../src/app/loja/tv/page.tsx", {
    "./tv-clock": { TvClock: "TvClock", TvUpdateStatus: "TvUpdateStatus" },
    "@/lib/queries/applications": { loadApprovalValidity: async () => new Map() },
    "@/lib/store/context": { requireStoreCan: async () => ({ storeId: "store-a", storeName: "Loja teste", client: {
      rpc: (name) => {
        rpc.push(name);
        if (name === "sales_since_summary") return { maybeSingle: async () => ({ data: { sale_count: 1, amount_cents: 2000 }, error: null }) };
        if (name === "store_approved_waiting_count") return Promise.resolve({ data: unavailable ? null : 501, error: unavailable ? { code: "offline" } : null });
        return Promise.resolve({ data: { goals: [] }, error: null });
      },
      from: () => ({ select: () => ({ in: async () => ({ count: 4, error: null }) }) }),
    } }) },
  });
  const page = await TvPage();
  assert.ok(rpc.includes("store_approved_waiting_count"));
  assert.ok(nodes(page, (node) => node.type === "CountUp" && node.props.value === 501).length);
  unavailable = true;
  assert.ok(nodes(await TvPage(), (node) => node.type === "ErrorNote" && node.props.retry).length);
});

function nodes(tree, predicate) {
  if (Array.isArray(tree)) return tree.flatMap((node) => nodes(node, predicate));
  if (!tree || typeof tree !== "object") return [];
  // Composite components also render slots passed as props.
  const { children, filters, actions } = tree.props ?? {};
  return [...(predicate(tree) ? [tree] : []), ...[children, filters, actions].flatMap((slot) => nodes(slot, predicate))];
}

test("customer list opens an in-place preview only for a listed customer and keeps private fields masked", async () => {
  const customer = { id: "customer-1", full_name: "Cliente QA", cpf: "12345678901", phone: "11987654321", neighborhood: "Centro", city: "Recife", created_at: "2026-11-01T10:00:00Z", birth_date: null, purchase_count: 2, spent_cents: 25000, is_late: false, last_status: "sale_completed", last_at: "2026-11-05T10:00:00Z", application_count: 2, total_count: 51 };
  const client = {
    async rpc(name) { return { data: name === "store_customer_neighborhoods" ? [] : [customer], error: null }; },
    from(table) {
      const data = table === "customers" ? [{ id: customer.id, archived_at: null }] : [];
      const result = { data, error: null };
      const query = new Proxy({}, { get: (_, key) => key === "then" ? resolve => resolve(result) : () => query });
      return query;
    },
  };
  const page = loadPage("../src/app/loja/clientes/page.tsx", {
    "@/lib/auth/step-up-target": { fullCpfExportHref: href => href },
    "@/lib/store/context": { requireStoreCan: async () => ({ client, storeId: "store-1", storeName: "Loja QA", user: { id: "user-1" }, membership: { role: "store_admin" } }) },
    "@/lib/security/document-ref.mjs": { ...documentRef, searchTerm: params => ({ term: params.q ?? "", ref: params.ref }) },
    "@/lib/store/list-filters": listFilters,
    "@/lib/store/customer-tags": { normalizeCustomerTag: value => value ?? null },
    "@/lib/ui/masks": { hideCpf: () => "***.***.***-**", hidePhone: () => "(**) *****-****" },
    "./importar/csv-model": { CUSTOMER_TEMPLATE: "template.csv" },
    "./live-search": { LiveSearchInput: "LiveSearchInput" },
  });
  const tree = await page({ searchParams: Promise.resolve({ q: "Cliente", filtro: "recorrentes", pagina: "2", ver: customer.id }) });
  const [drawer] = nodes(tree, node => node.type === "PreviewDrawer");
  assert.ok(drawer);
  assert.equal(drawer.props.title, customer.full_name);
  assert.match(drawer.props.closeHref, /q=Cliente/);
  assert.match(drawer.props.closeHref, /filtro=recorrentes/);
  assert.match(drawer.props.closeHref, /pagina=2/);
  assert.doesNotMatch(drawer.props.closeHref, /ver=/);
  assert.equal(nodes(tree, node => node.props?.["data-preview-id"] === customer.id).length, 1);
  assert.doesNotMatch(JSON.stringify(drawer), /12345678901/);

  const missing = await page({ searchParams: Promise.resolve({ q: "Cliente", ver: "customer-outside-current-list" }) });
  assert.equal(nodes(missing, node => node.type === "PreviewDrawer").length, 0);
});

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

const storeList = loadModule("../src/lib/store/application-list.ts", {
  "./list-filters": listFilters, "../ui/labels": { APPLICATION_STATUS_LABELS: {} },
});
const requestList = loadModule("../src/lib/queries/applications.ts", { "server-only": {}, "@/lib/queries/batch": {} });

function applicationPage(response = {}, { onLoad, onMembers, memberError = null } = {}) {
  const requests = [];
  const items = applications().rows.slice(0, 50).reverse().map(row => ({
    ...row, customer_name: `Cliente ${row.customer_id}`, display_status: row.status, sale_status: "active",
    contract_status: Number(row.id.split("-").at(-1)) % 2 === 0 ? "pending" : "accepted",
  }));
  const page = loadPage("../src/app/loja/solicitacoes/page.tsx", {
    "@/lib/store/context": { requireStoreCan: async (permission) => {
      assert.equal(permission, "propostas_ler");
      return { client: {
        rpc: async (name, args) => {
          if (name === "store_member_emails") {
            await onMembers?.();
            return { data: memberError ? null : [{ user_id: "other-user", email: "outro@example.test" }], error: memberError };
          }
          assert.equal(name, "application_request_list");
          requests.push(args);
          await onLoad?.();
          return { data: { items, page: 1, count: 123, status_counts: { sale_completed: 120, approved: 1, expired: 1, submitted: 1 }, waiting_count: 1, ...response }, error: null };
        },
        from: () => ({ select() { return this; }, eq() { return this; }, order() { return this; }, async limit() { return { data: [], error: null }; } }),
      }, storeId: "store-1", user: { id: "user-1" }, membership: { role: "store_admin" } };
    } },
    "@/lib/store/application-list": storeList,
    "@/lib/queries/applications": requestList,
  });
  return { render: async (params = {}) => page({ searchParams: Promise.resolve(params) }), requests };
}

const renderedRows = (tree) => nodes(tree, (node) => node.type === "tbody").flatMap((tbody) => tbody.props.children);
const rowIds = (tree) => renderedRows(tree).map((row) => row.key);

test("the list and preview identify who needs to act using only the available journey state", async () => {
  const base = { ...applications().rows[0], customer_name: "Cliente QA" };
  const cases = [
    ["submitted", {}, "CredCompras"],
    ["needs_information", {}, "Loja"],
    ["approved", {}, "Loja"],
    ["draft", { discarded_at: base.created_at }, null],
    ["sale_completed", { sale_status: "active", contract_status: "pending" }, "Cliente e loja"],
    ["sale_completed", { sale_status: "active", contract_status: "accepted", entry_status: "pending", entry_cents: 500, entry_charge_method: "store_pix" }, "Loja"],
    ["sale_completed", { sale_status: "active", contract_status: "accepted", entry_status: "paid", entry_cents: 500 }, null],
    ["cancelled", {}, null],
  ];
  for (const [status, fields, owner] of cases) {
    const { render } = applicationPage({ items: [{ ...base, status, display_status: status, ...fields }] });
    const tree = await render({ ver: base.id });
    const preview = nodes(tree, node => node.type === "PreviewDrawer")[0];
    for (const scope of [renderedRows(tree)[0], preview]) {
      const labels = nodes(scope, node => ["small", "li"].includes(node.type) && Array.isArray(node.props.children) && node.props.children[0] === "Quem precisa agir: ");
      assert.deepEqual(labels.map(node => node.props.children[1]), owner ? [owner] : [], status);
    }
  }
});

const statusSelect = (tree) => nodes(tree, (node) => node.type === "select" && node.props.id === "store-status")[0];
const statusCount = (tree, key) => {
  const option = nodes(statusSelect(tree), (node) => node.type === "option" && node.props.value === key)[0];
  return Number(option.props.children[1]?.match(/\((\d+)\)/)?.[1]);
};

test("repeated search parameters cannot break the application list", async () => {
  const { render, requests } = applicationPage();
  assert.equal(rowIds(await render({ q: ["um", "dois"] })).length, 50);
  assert.equal(requests[0].p_query, "");
});

test("an inherited object key is not an application status", async () => {
  const { render, requests } = applicationPage();
  const tree = await render({ filtro: "__proto__" });
  assert.equal(statusSelect(tree).props.defaultValue, "todas");
  assert.equal(requests[0].p_statuses, null);
});

test("application page renders only the returned items and preserves total status counts", async () => {
  const { render, requests } = applicationPage({ page: 2, count: 120 });
  const tree = await render({ filtro: "vendidas", pagina: "2" });
  assert.deepEqual(rowIds(tree), Array.from({ length: 50 }, (_, index) => `application-${49 - index}`));
  assert.deepEqual(requests[0].p_statuses, ["sale_completed"]);
  assert.equal(requests[0].p_page, 2);
  const keys = ["todas", "acao", "documentos", "aprovadas", "andamento", "rascunhos", "vendidas"];
  assert.deepEqual(keys.map(key => [key, statusCount(tree, key)]), [["todas", 123], ["acao", 1], ["documentos", 0], ["aprovadas", 1], ["andamento", 1], ["rascunhos", 0], ["vendidas", 120]]);
  assert.ok(nodes(tree, (node) => node.type === "a" && node.props.href?.includes("/exportar?filtro=vendidas")).length);
});

test("application filter changes give each resettable section its own React key", async () => {
  const { render } = applicationPage();
  const keysByFilter = [];
  for (const filtro of ["todas", "rascunhos"]) {
    const tree = await render({ filtro });
    const workspace = nodes(tree, (node) => node.type === "section" && node.props["aria-label"] === "Fila de solicitações")[0];
    const keyedChildren = workspace.props.children.filter((node) => node?.key != null);
    const keys = keyedChildren.map((node) => node.key);
    assert.equal(keys.length, 3);
    assert.equal(new Set(keys).size, keys.length);
    keysByFilter.push(keys);
  }
  assert.ok(keysByFilter[0].every((key, index) => key !== keysByFilter[1][index]));
});

test("action and contract filters ask for their respective statuses and contract state", async () => {
  const { render, requests } = applicationPage();
  await render({ filtro: "acao" });
  await render({ filtro: "contrato", pagina: "2" });
  assert.deepEqual(requests[0].p_statuses, ["needs_information", "approved"]);
  assert.equal(requests[0].p_pending_contract, false);
  assert.deepEqual(requests[1].p_statuses, ["sale_completed"]);
  assert.equal(requests[1].p_pending_contract, true);
  assert.equal(requests[1].p_page, 2);
});

test("pending contracts link directly to the acceptance step with the original list filters", async () => {
  const { render } = applicationPage({ page: 2, count: 120 });
  const tree = await render({ filtro: "vendidas", pagina: "2" });
  const accept = nodes(tree, (node) => typeof node.props.href === "string" && node.props.href.endsWith("#contrato"));
  assert.ok(accept.length > 0);
  assert.ok(accept.every((node) => node.props.href.includes("/venda?") && node.props.href.includes("voltar=")));
  assert.ok(accept.some((node) => node.props.href.includes("application-20/")));
  assert.ok(accept.every((node) => !node.props.href.includes("application-21/")));
});

test("expiry, owner, waiting, period, amount, sorting and phone filters are sent to the database", async () => {
  const { render, requests } = applicationPage();
  await render({ filtro: "expiradas", quem: "eu", ordem: "valor", de: "2026-10-31", ate: "2026-11-01", min: "101,15", max: "101,19", loja: "1", q: "99998888" });
  assert.deepEqual(requests[0], {
    p_statuses: ["expired"], p_management: "active", p_pending_contract: false, p_from: "2026-10-31", p_to: "2026-11-01",
    p_min: 10115, p_max: 10119, p_waiting: true, p_order: "valor", p_store_id: "store-1", p_query: "99998888",
    p_author: "user-1", p_page: 1,
  });
  await render({ quem: "other-user" });
  assert.equal(requests[1].p_author, "other-user");
});

test("an unavailable seller filter keeps the controls without loading or exporting the whole unit", async () => {
  for (const memberError of [null, { message: "offline" }]) {
    const { render, requests } = applicationPage({}, { memberError });
    const params = { quem: "outside-member", filtro: "vendidas", ordem: "valor" };
    const tree = await render(params);
    assert.equal(requests.length, 0);
    assert.equal(rowIds(tree).length, 0);
    assert.equal(statusSelect(tree).props.defaultValue, "vendidas");
    const [sellerSelect] = nodes(tree, (node) => node.type === "select" && node.props.name === "quem");
    assert.equal(sellerSelect.props.defaultValue, params.quem);
    assert.ok(nodes(sellerSelect, (node) => node.type === "option" && node.props.value === params.quem).length);
    assert.equal(nodes(tree, (node) => node.type === "ErrorNote")[0].props.retry ?? false, Boolean(memberError));
    const [toolbar] = nodes(tree, (node) => node.type === "ListToolbar");
    assert.ok(toolbar.props.active.some((item) => item.removeHref === "/loja/solicitacoes?filtro=vendidas&ordem=valor"));
    assert.equal(nodes(tree, (node) => node.type === "a" && node.props.href.includes("/solicitacoes/exportar")).length, 0);
    await render({ filtro: "vendidas", ordem: "valor" });
    assert.equal(requests[0].p_author, null);
  }
});

test("the request preview opens only for a row of the current list and keeps the filters in its links", async () => {
  const { render } = applicationPage({ page: 2, count: 120 });
  const tree = await render({ filtro: "vendidas", pagina: "2", ver: "application-20" });
  const [drawer] = nodes(tree, (node) => node.type === "PreviewDrawer");
  assert.equal(drawer.props.id, "application-20");
  assert.equal(drawer.props.closeHref, "/loja/solicitacoes?filtro=vendidas&pagina=2");
  assert.ok(nodes(drawer, (node) => node.type === "Link" && node.props.href === "/loja/solicitacoes/application-20?voltar=filtro%3Dvendidas%26pagina%3D2").length);
  const row = renderedRows(tree).find((item) => item.key === "application-20");
  assert.equal(row.props["data-preview"], "/loja/solicitacoes?filtro=vendidas&pagina=2&ver=application-20");
  for (const ver of ["outra-loja", "application-60", ["application-20", "x"]]) assert.equal(nodes(await render({ filtro: "vendidas", pagina: "2", ver }), (node) => node.type === "PreviewDrawer").length, 0);
  // A request outside the current filter is not previewed (approved row while viewing only sold ones).
  assert.equal(nodes(await render({ filtro: "vendidas", pagina: "2", ver: "special-0" }), (node) => node.type === "PreviewDrawer").length, 0);
});

test("the list starts independently of member lookup unless an explicit teammate must be validated", async () => {
  const events = [];
  const { render } = applicationPage({}, {
    onLoad: () => events.push("list start"),
    onMembers: async () => { await new Promise((resolve) => setImmediate(resolve)); events.push("members ready"); },
  });
  await render({ q: "99998888" });
  assert.deepEqual(events, ["list start", "members ready"]);
  events.length = 0;
  await render({ quem: "other-user" });
  assert.deepEqual(events, ["members ready", "list start"]);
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
      "@/lib/queries/applications": { loadApplicationRows: async () => empty, loadApprovalValidity: async () => ({ validUntil: new Map(), error: null }) },
      "@/lib/queries/billing": { loadSaleContextResult: async () => ({ contexts: new Map(), error: null }) },
    });
    const tree = await page({ searchParams: Promise.resolve({}) });
    const seesMoney = staffProfile !== "vendedor";
    assert.equal(reads.includes("payout_summary"), seesMoney, staffProfile);
    assert.equal(reads.includes("store_fees"), seesMoney, staffProfile);
    assert.ok(reads.includes("store_home_summary"));
    for (const deferred of ["store_benchmarks", "store_customer_list", "store_repurchase_candidates"]) assert.equal(reads.includes(deferred), false, deferred);
    // Admin-only reads (goal gauge, NPS survey, first steps) never run for staff.
    for (const adminOnly of ["store_insights", "store_nps", "store_products", "store_payout_account", "store_onboarding_status"]) assert.equal(reads.includes(adminOnly), false, `${staffProfile}: ${adminOnly}`);
    assert.equal(nodes(tree, (node) => node.props?.["aria-label"] === (seesMoney ? "Ainda vai cair na sua conta" : "Prontas para concluir")).length, 1);
  }
});

test("home insights use the active store and do not return customer details", async () => {
  const calls = [];
  const client = { async rpc(name, args) {
    calls.push([name, args]);
    if (name === "store_benchmarks") return { data: { month_to_date_cents: 6200, last_month_same_day_cents: 10000 }, error: null };
    if (name === "store_customer_list") return { data: [{ full_name: "Private Customer", total_count: 2 }], error: null };
    return { data: [{ full_name: "Private Customer" }, { full_name: "Another Customer" }], error: null };
  } };
  const route = loadModule("../src/app/api/loja/home-insights/route.ts", {
    "@/lib/store/context": { requireStore: async () => ({ client, storeId: "active-store", membership: { store_id: "stale-membership-store", role: "store_admin" } }) },
    "@/lib/store/permissions": { storeCan: (_membership, capability) => ["clientes_ler", "vender"].includes(capability) },
  });

  const response = await route.GET();
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(await response.json(), { canSell: true, monthToDateCents: 6200, lastMonthSameDayCents: 10000, birthdayCount: 2, repurchaseCount: 2 });
  assert.deepEqual(calls.map(([name]) => name), ["store_benchmarks", "store_customer_list", "store_repurchase_candidates"]);
  assert.equal(calls[1][1].p_store_id, "active-store");
  assert.equal(JSON.stringify(calls).includes("Private Customer"), false);
});

test("home insights forward only the server-resolved unit to Go when configured", async () => {
  const previousURL = process.env.GO_BACKEND_INTERNAL_URL;
  const previousFetch = globalThis.fetch;
  process.env.GO_BACKEND_INTERNAL_URL = "http://go-backend:8080";
  let forwarded;
  const client = { auth: { getSession: async () => ({ data: { session: { access_token: "verified-session-token" } } }) } };
  globalThis.fetch = async (url, options) => {
    forwarded = { url: String(url), options };
    return new Response(JSON.stringify({ canSell: true, monthToDateCents: 20, lastMonthSameDayCents: 30, birthdayCount: null, repurchaseCount: null }), {
      headers: { "content-type": "application/json", "cache-control": "private, no-store" },
    });
  };
  try {
    const route = loadModule("../src/app/api/loja/home-insights/route.ts", {
      "@/lib/store/context": { requireStore: async () => ({ client, storeId: "active-store-from-server", membership: { role: "store_admin" } }) },
      "@/lib/store/permissions": { storeCan: () => true },
    });
    const response = await route.GET(new Request("http://next.test/api/loja/home-insights"));
    assert.equal(response.status, 200);
    assert.equal(forwarded.url, "http://go-backend:8080/api/loja/home-insights");
    assert.equal(forwarded.options.headers.authorization, "Bearer verified-session-token");
    assert.equal(forwarded.options.headers["x-active-store"], "active-store-from-server");
    assert.equal(forwarded.options.redirect, "manual");
  } finally {
    globalThis.fetch = previousFetch;
    if (previousURL === undefined) delete process.env.GO_BACKEND_INTERNAL_URL;
    else process.env.GO_BACKEND_INTERNAL_URL = previousURL;
  }
});

test("home insights fall back to Next when Go returns a server error", async () => {
  const previousURL = process.env.GO_BACKEND_INTERNAL_URL;
  const previousFetch = globalThis.fetch;
  process.env.GO_BACKEND_INTERNAL_URL = "http://go-backend:8080";
  const calls = [];
  const client = {
    auth: { getSession: async () => ({ data: { session: { access_token: "verified-session-token" } } }) },
    async rpc(name) {
      calls.push(name);
      if (name === "store_benchmarks") return { data: { month_to_date_cents: 6200, last_month_same_day_cents: 10000 }, error: null };
      return { data: [], error: null };
    },
  };
  globalThis.fetch = async () => new Response("backend unavailable", { status: 503 });
  try {
    const route = loadModule("../src/app/api/loja/home-insights/route.ts", {
      "@/lib/store/context": { requireStore: async () => ({ client, storeId: "active-store", membership: { role: "store_admin" } }) },
      "@/lib/store/permissions": { storeCan: () => true },
    });
    const response = await route.GET(new Request("http://next.test/api/loja/home-insights"));
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { canSell: true, monthToDateCents: 6200, lastMonthSameDayCents: 10000, birthdayCount: 0, repurchaseCount: 0 });
    assert.deepEqual(calls, ["store_benchmarks", "store_customer_list", "store_repurchase_candidates"]);
  } finally {
    globalThis.fetch = previousFetch;
    if (previousURL === undefined) delete process.env.GO_BACKEND_INTERNAL_URL;
    else process.env.GO_BACKEND_INTERNAL_URL = previousURL;
  }
});

test("store greeting reuses the current membership display name", async () => {
  let loadedAccessContext = false;
  const context = loadModule("../src/lib/store/context.ts", {
    react: { cache: (fn) => fn },
    "next/navigation": { redirect: () => { throw new Error("unexpected redirect"); } },
    "@/lib/auth/access": { requireRole: async () => { loadedAccessContext = true; } },
  });
  const currentUser = { user_metadata: {} };
  const membership = { display_name: "Rosangela Loja" };

  assert.equal(await context.loadStoreFirstName(currentUser, membership), "Rosangela");
  assert.equal(await context.loadStoreFirstName({ user_metadata: { full_name: "Gustavo Lopes" } }, membership), "Gustavo");
  assert.equal(loadedAccessContext, false);
});

test("home insights omit client queries without the corresponding store capabilities", async () => {
  const calls = [];
  const route = loadModule("../src/app/api/loja/home-insights/route.ts", {
    "@/lib/store/context": { requireStore: async () => ({ client: { async rpc(name) { calls.push(name); return { data: null, error: null }; } }, storeId: "store-1", membership: { role: "store_staff" } }) },
    "@/lib/store/permissions": { storeCan: () => false },
  });
  assert.deepEqual(await (await route.GET()).json(), { canSell: false, monthToDateCents: null, lastMonthSameDayCents: null, birthdayCount: null, repurchaseCount: null });
  assert.deepEqual(calls, ["store_benchmarks"]);
});

test("home insights keep repurchase and sales-drop controls behind selling capability", async () => {
  const calls = [];
  const route = loadModule("../src/app/api/loja/home-insights/route.ts", {
    "@/lib/store/context": { requireStore: async () => ({ client: { async rpc(name) { calls.push(name); return { data: name === "store_benchmarks" ? { month_to_date_cents: 100, last_month_same_day_cents: 1000 } : [], error: null }; } }, storeId: "store-1", membership: { role: "store_staff" } }) },
    "@/lib/store/permissions": { storeCan: (_membership, capability) => capability === "clientes_ler" },
  });
  const data = await (await route.GET()).json();
  assert.equal(data.canSell, false);
  assert.equal(data.birthdayCount, 0);
  assert.equal(data.repurchaseCount, null);
  assert.deepEqual(calls, ["store_benchmarks", "store_customer_list"]);
});

test("home insights do not render the sales-drop or repurchase link without selling access", () => {
  const insights = loadModule("../src/components/store/home-insights.tsx", {
    react: { useEffect() {}, useState: () => [{ canSell: false, monthToDateCents: 100, lastMonthSameDayCents: 1000, birthdayCount: 0, repurchaseCount: null }, () => {}] },
  });
  const tree = insights.StoreHomeInsights();
  assert.equal(nodes(tree, (node) => node.type === "a" && node.props.href === "/loja/recompra").length, 0);
});

test("setup of a new unit starts with its receiving account and shows optional team and public form links", async () => {
  const accounts = [];
  const client = {
    from() { const query = new Proxy({}, { get: (_, key) => key === "then" ? resolve => resolve({ data: null, count: 0, error: null }) : () => query }); return query; },
    async rpc(name, args) {
      if (name === "store_onboarding_status") accounts.push(args);
      return { data: null, error: null };
    },
  };
  const page = loadPage("../src/app/loja/page.tsx", {
    "@/lib/store/context": { requireStore: async () => ({ client, storeId: "branch-1", user: { id: "owner-1" }, membership: { role: "store_admin" }, mfaEnabled: false }), loadStoreFirstName: async () => "" },
    "@/lib/queries/applications": { loadApplicationRows: async () => ({ rows: [], customers: new Map(), error: null }), loadApprovalValidity: async () => ({ validUntil: new Map(), error: null }) },
    "@/lib/queries/billing": { loadSaleContextResult: async () => ({ contexts: new Map(), error: null }) },
  });
  const tree = await page({ searchParams: Promise.resolve({}) });
  const [setup] = nodes(tree, node => node.props["aria-labelledby"] === "store-start-title");
  const links = nodes(setup, node => node.type === "Link").map(node => node.props.href);
  assert.deepEqual(accounts, [undefined]);
  assert.equal(links[0], "/loja/perfil#credenciamento");
  assert.ok(links.includes("/loja/conta"));
  assert.ok(links.includes("/loja/equipe"));
  assert.ok(links.includes("/loja/divulgacao"));
  assert.equal(nodes(setup, node => node.type === "progress")[0].props.max, nodes(setup, node => node.type === "li").length);
});

test("home highlights only an open counter request and keeps monthly sales before recent activity", async () => {
  const client = {
    from() { const query = new Proxy({}, { get: (_, key) => key === "then" ? resolve => resolve({ data: null, count: 0, error: null }) : () => query }); return query; },
    rpc: async () => ({ data: null, error: null }),
  };
  const rows = applications().rows.slice(0, 3).map((row, index) => ({ ...row, customer_waiting: true, status: index === 1 ? "submitted" : "sale_completed" }));
  const page = loadPage("../src/app/loja/page.tsx", {
    "@/lib/store/context": { requireStore: async () => ({ client, storeId: "store-1", user: { id: "user-1" }, membership: { role: "store_staff", staff_profile: "vendedor" } }), loadStoreFirstName: async () => "" },
    "@/lib/queries/applications": { loadApplicationRows: async () => ({ ...applications(), rows }), loadApprovalValidity: async () => ({ validUntil: new Map(), error: null }) },
    "@/lib/queries/billing": { loadSaleContextResult: async () => ({ contexts: new Map(), error: null }) },
  });
  const tree = await page({ searchParams: Promise.resolve({}) });
  const counter = nodes(tree, node => node.props?.className === "overview-counter")[0];
  assert.ok(counter);
  assert.equal(nodes(counter, node => node.type === "Link")[0].props.href, `/loja/solicitacoes/${rows[1].id}`);
  const widgets = nodes(tree, node => node.type === "OrbynCard");
  const salesIndex = widgets.findIndex(node => node.props["aria-label"] === "Vendas hoje");
  assert.ok(salesIndex >= 0 && salesIndex < widgets.findIndex(node => node.props["aria-labelledby"] === "store-recent-applications"));
});

test("counter card and native table show the same recent requests and actions", async () => {
  const client = {
    from() { const query = new Proxy({}, { get: (_, key) => key === "then" ? resolve => resolve({ data: null, count: 0, error: null }) : () => query }); return query; },
    rpc: async () => ({ data: null, error: null }),
  };
  const { rows: sample, customers, ...results } = applications();
  const rows = ["approved", "needs_information", "approved"].map((status, index) => ({ ...sample[index], status, sale_description: "Óculos de demonstração" }));
  const page = loadPage("../src/app/loja/page.tsx", {
    "@/lib/store/context": { requireStore: async () => ({ client, storeId: "store-1", user: { id: "user-1" }, membership: { role: "store_admin" } }), loadStoreFirstName: async () => "" },
    "@/lib/queries/applications": { loadApplicationRows: async () => ({ ...results, rows, customers }), loadApprovalValidity: async () => ({ validUntil: new Map([[rows[0].id, today], [rows[2].id, "2026-01-01"]]), error: null }) },
    "@/lib/queries/billing": { loadSaleContextResult: async () => ({ contexts: new Map(), error: null }) },
  });
  const tree = await page({ searchParams: Promise.resolve({}) });
  const [recent] = nodes(tree, node => node.props?.["aria-labelledby"] === "store-recent-applications");
  const [table] = nodes(recent, node => node.type === "table");
  assert.equal(nodes(table, node => node.type === "caption")[0]?.props.children, "As 5 solicitações mais recentes, conforme seu perfil");
  const [cards] = nodes(recent, node => node.type === "ol" && node.props.className === "overview-recent-list");
  assert.ok(cards);
  const links = (layout) => nodes(layout, node => node.props?.href?.startsWith("/loja/solicitacoes/")).map(node => node.props.href);
  assert.deepEqual(links(table), links(cards));
  assert.deepEqual(links(cards), [
    "/loja/solicitacoes/application-0", "/loja/solicitacoes/application-0/venda#confirmar-venda",
    "/loja/solicitacoes/application-1", "/loja/solicitacoes/application-1#pendencia", "/loja/solicitacoes/application-2",
  ]);
  assert.equal(nodes(cards, node => node.type === "li").length, 3);
  assert.equal(nodes(cards, node => node.type === "dl").length, 3);
});

test("counter keeps next actions available when approval validity or sale context cannot be checked", async () => {
  for (const failed of ["approval", "sale"]) {
    const row = { ...applications().rows[0], status: "approved" };
    const failure = { code: "query_unavailable" };
    const client = {
      from(table) {
        const data = table === "sales" ? [{ id: "sale-1", created_at: "2026-11-21T00:00:00Z" }] : null;
        const query = new Proxy({}, { get: (_, key) => key === "then" ? resolve => resolve({ data, count: 0, error: null }) : () => query });
        return query;
      },
      rpc: async () => ({ data: null, error: null }),
    };
    const page = loadPage("../src/app/loja/page.tsx", {
      "@/lib/store/context": { requireStore: async () => ({ client, storeId: "store-1", user: { id: "user-1" }, membership: { role: "store_admin" } }), loadStoreFirstName: async () => "" },
      "@/lib/queries/applications": { loadApplicationRows: async () => ({ ...applications(), rows: [row] }),
        loadApprovalValidity: async () => ({ validUntil: new Map(), error: failed === "approval" ? failure : null }) },
      "@/lib/queries/billing": { loadSaleContextResult: async () => ({ contexts: new Map(), error: failed === "sale" ? failure : null }) },
    });
    const tree = await page({ searchParams: Promise.resolve({}) });
    const [pending] = nodes(tree, node => node.props.id === "pendencias");
    assert.ok(nodes(pending, node => node.props.children === "Não foi possível carregar todas as pendências.").length, failed);
    assert.equal(nodes(pending, node => node.props.children === "Nenhuma ação pendente.").length, 0, failed);
  }
});
