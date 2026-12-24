import * as format from "../src/lib/format.ts";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import ts from "typescript";
import { readFileSync } from "node:fs";
import * as terms from "../src/lib/billing/payment-terms.ts";
import { parseMoneyCents } from "../src/lib/ui/money.ts";
import { storeCan } from "../src/lib/store/permissions.ts";
import { storeQueryText, storeListPage, storeFilterDay, storeContactPhone } from "../src/lib/store/list-filters.ts";
import * as documentRef from "../src/lib/security/document-ref.mjs";
import * as fieldReceipt from "../src/lib/security/field-receipt.mjs";
import * as activeUnit from "../src/lib/store/active-unit.mjs";
import { trainingScore } from "../src/lib/store/training.ts";
import { publicStoreLink } from "../src/lib/store/public-link.ts";
import * as cnpj from "../src/lib/validation/cnpj.ts";
import * as customerEmail from "../src/lib/customer/email.ts";
import * as birthDate from "../src/lib/validation/customer-birth-date.ts";
import { readSource } from "./_source.mjs";

const require = createRequire(import.meta.url);
const components = new Proxy({}, { get: (_, name) => name === "__esModule" ? true : String(name) });

test("installment wording matches cent allocation across first and remaining installments", () => {
  const show = (count, total) => terms.formatInstallmentBreakdown(count, total, String);
  assert.equal(show(3, 1002), "3x de 334");
  assert.equal(show(3, 1001), "2 primeiras de 334 e 1 de 333");
  assert.equal(show(3, 1000), "1ª de 334 e 2 de 333");
  assert.equal(show(1, 1000), "1x de 1000");
});

test("a entrada automática escolhe somente a matriz ativa retornada para a sessão e preserva a escolha da aba", async () => {
  const matrix = "00000000-0000-4000-8000-000000000011";
  const branch = "00000000-0000-4000-8000-000000000012";
  const network = [{ store_id: branch, active: true, is_head_office: false }, { store_id: matrix, active: true, is_head_office: true }];
  for (const [rows, explicit, role, path, chosen] of [
    [network, false, "store_admin", "/inicio?matriz=1", [matrix]],
    [network, true, "store_admin", "/unidades", []],
    [network, false, "store_staff", "/unidades", []],
    [[network[0], { ...network[1], active: false }], false, "store_admin", "/unidades", []],
    [null, false, "store_admin", "/unidades", []],
  ]) {
    const picks = [];
    const route = load("../src/app/inicio/matriz/route.ts", {
      "@/lib/auth/access": { getAccessContext: async () => ({
        membership: { active: true, role }, unit: { needsChoice: true },
        client: { rpc: async (name) => { assert.equal(name, "my_store_network"); return { data: rows, error: rows ? null : { code: "unavailable" } }; } },
      }) },
      "@/lib/store/active-unit.ts": { requestUnitSelection: async () => ({ explicit }) },
      "@/app/actions/units": { selectUnitForNavigation: async data => { picks.push(data.get("unit_id")); return { href: "/loja", unitId: matrix }; } },
    });
    await assert.rejects(route.GET(), error => error.path === path);
    assert.deepEqual(picks, chosen);
  }
});

function load(path, overrides = {}) {
  const source = readFileSync(new URL(path, import.meta.url), "utf8"); // raw: compiled
  const output = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  const module = { exports: {} };
  new Function("require", "module", "exports", output)(name => {
    if (Object.hasOwn(overrides, name)) return overrides[name];
    if (name === "react/jsx-runtime") return require(name);
    if (name === "next/link") return { __esModule: true, default: "Link" };
    if (name === "./operator-preapproval-disclosure") return components;
    if (name === "lucide-react" || name.startsWith("@/components/")) return components;
    if (name === "@/lib/billing/payment-terms") return terms;
    if (name === "@/lib/billing/buyer-company") return load("../src/lib/billing/buyer-company.ts", { "@/lib/validation/cnpj": cnpj });
    if (name === "@/lib/ui/money") return { parseMoneyCents };
    if (name === "@/lib/customer/email") return customerEmail;
    if (name === "@/lib/security/document-ref.mjs") return documentRef;
    if (name === "@/lib/security/field-receipt.mjs") return fieldReceipt;
    if (name === "@/lib/security/field-queue-key.mjs") return { fieldQueueKey: () => null };
    if (name === "@/lib/preview/client") return { isPreviewMode: async () => false };
    if (name === "@/lib/store/active-unit.mjs") return activeUnit;
    if (name === "@/lib/store/wanted-product") return load("../src/lib/store/wanted-product.ts");
    if (name === "@/lib/store/application-list-return") return load("../src/lib/store/application-list-return.ts");
    if (name === "next/navigation") return { redirect(path) { throw Object.assign(new Error(`REDIRECT ${path}`), { path }); }, notFound() { throw new Error("NOT_FOUND"); } };
    if (name === "@/lib/ui/labels") return { formatCents: String, formatDateTime: String };
    throw new Error(`Unexpected import: ${name}`);
  }, module, module.exports);
  return module.exports;
}
function nodes(tree, predicate) {
  if (Array.isArray(tree)) return tree.flatMap(item => nodes(item, predicate));
  if (!tree || typeof tree !== "object") return [];
  // ListToolbar keeps the less used fields in its `filters` prop.
  return [...(predicate(tree) ? [tree] : []), ...nodes(tree.props?.children, predicate), ...nodes(tree.props?.filters, predicate)];
}
const settings = { default_addon_rate_bps: 1299, default_weekly_rate_bps: 999, default_fortnightly_rate_bps: 899, commission_rate_bps: 500 };
async function simulatorPage(overrides = {}) {
  const gates = [];
  const responses = { settings: { data: settings, error: null }, fees: { data: { commission_rate_bps: 500 }, error: null }, maximum: { data: 12, error: null }, products: { data: [], error: null }, ...overrides };
  const client = {
    from(table) {
      const response = table === "platform_settings" ? responses.settings : responses.products;
      const query = { select: () => query, eq: () => query, order: () => query, limit: () => query, maybeSingle: () => query, then: (resolve, reject) => Promise.resolve(response).then(resolve, reject) };
      return query;
    },
    rpc(name) { const response = name === "my_max_installments" ? responses.maximum : responses.fees; return Object.assign(Promise.resolve(response), { maybeSingle: () => Promise.resolve(response) }); },
  };
  const context = { client, storeId: "store-1", storeName: "Loja de teste", membership: { role: "store_admin" } };
  const page = load("../src/app/loja/simulador/page.tsx", {
    "@/lib/store/context": { requireStore: async () => context, requireStoreCan: async capability => { gates.push(capability); return context; } },
    "./simulator": { Simulator: "Simulator" }, "./simulator.css": {},
    "@/components/chronicle/page-header": { PageHeader: "PageHeader" },
  }).default;
  return { tree: await page({ searchParams: Promise.resolve({}) }), gates };
}

test("simulator page requires permission to create proposals", async () => {
  const { gates } = await simulatorPage();
  assert.deepEqual(gates, ["propostas_criar"]);
});
for (const [label, overrides] of [
  ["unread settings", { settings: { data: null, error: { message: "offline" } } }],
  ["missing settings", { settings: { data: null, error: null } }],
  ["unread effective fee", { fees: { data: null, error: { message: "offline" } } }],
  ["unread installment limit", { maximum: { data: null, error: { message: "offline" } } }],
  ["invalid rate", { settings: { data: { ...settings, default_addon_rate_bps: -1 }, error: null } }],
  ["invalid commission", { fees: { data: { commission_rate_bps: 10001 }, error: null } }],
  ["invalid limit", { maximum: { data: 0, error: null } }],
]) test(`simulator blocks guessed prices after ${label}`, async () => {
  const { tree } = await simulatorPage(overrides);
  assert.equal(nodes(tree, n => n.type === "Simulator").length, 0);
  assert.ok(nodes(tree, n => n.type === "ErrorNote" && n.props.retry).length);
});
test("saved-product read failure is recoverable without blocking a valid manual simulation", async () => {
  const { tree } = await simulatorPage({ products: { data: null, error: { message: "offline" } } });
  assert.equal(nodes(tree, n => n.type === "Simulator").length, 1);
  assert.ok(nodes(tree, n => n.type === "ErrorNote" && n.props.retry).length);
});
test("valid simulation uses actual rates, fee and store limit", async () => {
  const { tree } = await simulatorPage();
  const simulator = nodes(tree, n => n.type === "Simulator")[0];
  assert.deepEqual(simulator.props.rates, { monthly: 1299, weekly: 999, fortnightly: 899 });
  assert.equal(simulator.props.commissionRateBps, 500);
  assert.equal(simulator.props.maxInstallments, 12);
});
for (const frequency of terms.PAYMENT_FREQUENCIES) test(`a store limited to 1 installment has a usable ${frequency} simulation`, () => {
  const Simulator = load("../src/app/loja/simulador/simulator.tsx", { react: { useMemo: callback => callback(), useState: value => [value, () => {}] }, "./store-sale-comparison": { StoreSaleComparison: "StoreSaleComparison", StoreCommissionPreview: "StoreCommissionPreview" } }).Simulator;
  const tree = Simulator({ rates: terms.DEFAULT_PAYMENT_RATES_BPS, commissionRateBps: 500, storeName: "Loja", products: [], maxInstallments: 1, initial: { amount: "1000,00", entry: "0", frequency } });
  assert.ok(nodes(tree, n => n.props?.href?.includes("parcelas=1")).length);
});

test("store permissions keep seller and cashier tasks separate", () => {
  for (const [role, profile, sell, finance] of [["store_admin", null, true, true], ["store_staff", "gerente", true, true], ["store_staff", "vendedor", true, false], ["store_staff", "caixa", false, true], ["operator", null, false, false]]) {
    assert.equal(storeCan({ role, staff_profile: profile }, "vender"), sell);
    assert.equal(storeCan({ role, staff_profile: profile }, "financeiro"), finance);
  }
});
test("URL filters reject repeated text, bound pages and check calendar dates", () => {
  assert.equal(storeQueryText(["one", "two"]), "");
  assert.equal(storeQueryText("  cliente  "), "cliente");
  assert.equal(storeListPage("2.8"), 2); assert.equal(storeListPage("Infinity"), 1); assert.equal(storeListPage("-1"), 1); assert.equal(storeListPage("99999999"), 100000);
  assert.equal(storeFilterDay("2026-02-30"), ""); assert.equal(storeFilterDay("2024-02-29"), "2024-02-29");
});
test("WhatsApp handles national or +55 numbers without duplicated prefix", () => {
  assert.equal(storeContactPhone("(11) 99999-1234"), "5511999991234"); assert.equal(storeContactPhone("+55 (11) 99999-1234"), "5511999991234"); assert.equal(storeContactPhone("123"), null);
});
test("training computes the score from valid answers and rejects forged module/input", () => {
  assert.equal(trainingScore("ficha", [1, 1]), 100); assert.equal(trainingScore("ficha", [1, 0]), 50); assert.equal(trainingScore("ficha", [0, 0]), 0);
  for (const [module, answers] of [["__proto__", [1, 1]], ["ficha", [100]], ["ficha", [1, 9]], ["ficha", [1, "1"]], ["ficha", null]]) assert.equal(trainingScore(module, answers), null);
});
test("public links require a complete, safe origin and an encoded store slug", t => {
  const previous = { STORE_HOST: process.env.STORE_HOST, APP_URL: process.env.APP_URL, NODE_ENV: process.env.NODE_ENV };
  t.after(() => { for (const [key, value] of Object.entries(previous)) value === undefined ? delete process.env[key] : process.env[key] = value; });
  process.env.NODE_ENV = "production"; process.env.STORE_HOST = "loja.example"; delete process.env.APP_URL;
  assert.equal(publicStoreLink("ficha", "loja/abc?x=1"), "https://loja.example/ficha/loja%2Fabc%3Fx%3D1"); assert.equal(publicStoreLink("ficha", null), null);
  delete process.env.STORE_HOST; process.env.APP_URL = "http://loja.example"; assert.equal(publicStoreLink("ficha", "loja"), null);
  process.env.APP_URL = "https://user:pass@loja.example"; assert.equal(publicStoreLink("ficha", "loja"), null);
});

test("global search rejects a repeated URL query without crashing", async () => {
  const SearchResults = load("../src/components/search-results.tsx", {
    "@/lib/queries/batch": { selectByIds: async () => ({ data: [], error: null }) },
    "@/lib/queries/search-commerce": { COMMERCE_LABELS: {} },
    "@/lib/ui/search-params.mjs": { queryText: storeQueryText },
  }).SearchResults;
  const tree = await SearchResults({ client: {}, area: "store", query: ["um", "dois"] });
  assert.equal(nodes(tree, node => node.type === "input" && node.props.name === "q")[0].props.defaultValue, "");
});
test("global search read failure never claims no results", async () => {
  const query = new Proxy({}, { get: (_, key) => key === "then" ? resolve => resolve({ data: null, error: { message: "offline" } }) : () => query });
  const SearchResults = load("../src/components/search-results.tsx", {
    "@/lib/queries/batch": { selectByIds: async () => ({ data: [], error: null }) },
    "@/lib/queries/search-commerce": { COMMERCE_LABELS: {}, searchCommerce: async () => null },
    "@/lib/ui/search-params.mjs": { queryText: storeQueryText },
  }).SearchResults;
  const tree = await SearchResults({ client: { from: () => query }, area: "store", query: "Maria" });
  assert.ok(nodes(tree, node => node.type === "ErrorNote" && node.props.retry).length);
  assert.equal(nodes(tree, node => node.props?.className === "empty-state").length, 0);
});
test("preapproval filters reject inherited keys before querying", async () => {
  let selected;
  const Page = load("../src/app/operador/pre-aprovados/page.tsx", {
    "@/lib/operator/context": { requireOperatorPermission: async permission => {
      assert.equal(permission, "credit");
      return { client: { rpc: async (name, args) => { if (name === "operator_preapproval_list") { selected = args.p_filter; return { data: [], error: null }; } return { data: null, error: null }; } } };
    } },
    "@/app/actions/preapprovals": {},
    "@/app/actions/credit-lists": {},
    "@/lib/queries/batch": { selectByIds: async () => ({ data: [], error: null }) },
    "@/components/list-pagination": { positivePage: () => 1, ListPagination: "ListPagination" },
    "./copy-message": {},
    "./preapproval-batch-revoke": {},
    "./operator-preapprovals.css": {},
    "@/lib/ui/labels": { todayInBrazil: () => "2026-11-06", formatCents: String, formatCpf: String, formatDateTime: String, formatDay: String },
    "@/lib/ui/search-params.mjs": { queryText: storeQueryText },
  }).default;
  await Page({ searchParams: Promise.resolve({ filtro: "__proto__" }) });
  assert.equal(selected, "active");
});
for (const fail of ["authors", "changes"]) test(`settings history keeps a recoverable section on ${fail} read failure`, async () => {
  const item = { id: "change-1", actor_id: "person-1", event_type: "settings.changed", unit_name: null, created_at: "2026-11-01T12:00:00Z", details: {} };
  const response = { data: fail === "changes" ? null : { items: [item], count: 1 }, error: fail === "changes" ? { message: "offline" } : null };
  const Page = load("../src/app/operador/configuracoes/historico/page.tsx", {
    zod: require("zod"),
    "@/lib/operator/context": { requireOperatorPermission: async () => ({ client: { rpc: async name => name === "operator_settings_history" ? response : { data: null, error: { message: "offline" } } } }) },
    "@/lib/operator/setting-labels": { SETTING_LABELS: {}, settingValue: String, settingsDifferences: () => [["commission", { de: 500, para: 400 }]] },
    "../settings-page-heading": { SettingsPageHeading: "SettingsPageHeading" },
    "@/app/actions/settings-revert": { revertSettingsChange: () => {} },
    "@/lib/operator/settings-history": { REVERTIBLE_SETTINGS: new Set() },
    "@/lib/ui/labels": { AUDIT_EVENT_LABELS: {}, formatDateTime: String },
    "../settings-actions": { ConfirmButton: "ConfirmButton" },
    "@/components/list-pagination": { positivePage: () => 1, ListPagination: "ListPagination" },
    "@/lib/ui/search-params.mjs": { queryText: storeQueryText },
  }).default;
  const tree = await Page({ searchParams: Promise.resolve({}) });
  assert.ok(nodes(tree, node => node.type === "AdminAlert" && node.props.tone === (fail === "authors" ? "warning" : "danger")).length);
  if (fail === "authors") assert.equal(nodes(tree, node => node.type === "tr").length, 2);
});

test("settings history keeps filters when paging and does not undo a unit fee from this screen", async () => {
  const actor = "d49fdaaa-773e-486e-ba66-169df72300aa";
  const item = { id: "event", actor_id: actor, event_type: "store.fees_changed", unit_name: "Filial QA", created_at: "2026-11-01T12:00:00Z", details: { commission_from: 500, commission_to: 700 } };
  const { default: Page } = load("../src/app/operador/configuracoes/historico/page.tsx", {
    zod: require("zod"),
    "@/lib/operator/context": { requireOperatorPermission: async permission => {
      assert.equal(permission, "admin");
      return { client: { async rpc(name, params) {
        if (name === "operator_team") return { data: [{ user_id: actor, email: "qa@example.invalid" }] };
        assert.equal(name, "operator_settings_history");
        assert.deepEqual(params, { p_scope: "store", p_actor: actor, p_page: 2 });
        return { data: { items: [item], count: 31 } };
      } } };
    } },
    "@/lib/operator/setting-labels": { SETTING_LABELS: { commission_rate_bps: "Comissão" }, settingValue: String },
    "@/lib/operator/settings-history": { REVERTIBLE_SETTINGS: new Set(["commission_rate_bps"]) },
    "@/components/list-pagination": { positivePage: Number, ListPagination: "ListPagination" },
    "@/lib/ui/search-params.mjs": { queryText: storeQueryText },
    "@/lib/ui/labels": { formatDateTime: String, AUDIT_EVENT_LABELS: { "store.fees_changed": "Tarifas alteradas" } },
    "../settings-page-heading": { SettingsPageHeading: "SettingsPageHeading" },
    "../settings-actions": { ConfirmButton: "ConfirmButton" },
    "@/app/actions/settings-revert": { revertSettingsChange: () => {} },
  });
  const tree = await Page({ searchParams: Promise.resolve({ origem: "store", pessoa: actor, pagina: "2" }) });
  assert.match(JSON.stringify(tree), /Filial QA/);
  assert.equal(nodes(tree, node => node.type === "ConfirmButton").length, 0);
  assert.equal(nodes(tree, node => node.type === "AdminPagination")[0].props.href(1), `/operador/configuracoes/historico?pagina=1&origem=store&pessoa=${actor}`);
});

async function newApplicationPage(failure, params = {}, tables = {}, identity = { storeId: "store-1", userId: "user-1" }) {
  const responses = {
    platform_settings: { data: settings, error: failure === "settings" ? { message: "offline" } : null },
    store_products: { data: [], error: failure === "products" ? { message: "offline" } : null },
    ...tables,
  };
  const client = {
    from(table) {
      const response = responses[table] ?? { data: null, error: null };
      if (table === "product_variants" && identity.variantQueries) {
        const read = { filters: {}, ids: [], range: [] };
        identity.variantQueries.push(read);
        const query = {
          select: () => query,
          eq: (key, value) => { read.filters[key] = value; return query; },
          in: (_key, ids) => { read.ids = ids; return query; },
          order: () => query,
          range: (from, to) => {
            read.range = [from, to];
            if (from === identity.failVariantPage) return Promise.resolve({ data: null, error: { message: "offline" } });
            return Promise.resolve({ ...response, data: response.data.filter(row => read.ids.includes(row.product_id)).slice(from, to + 1) });
          },
        };
        return query;
      }
      const query = new Proxy({}, { get: (_, key) => key === "then" ? (resolve, reject) => Promise.resolve(response).then(resolve, reject) : () => query });
      return query;
    },
    rpc(name) { const response = { data: name === "my_max_installments" ? 12 : { commission_rate_bps: 500 }, error: failure === name ? { message: "offline" } : null }; return Object.assign(Promise.resolve(response), { maybeSingle: () => Promise.resolve(response) }); },
  };
  const Page = load("../src/app/loja/solicitacoes/nova/page.tsx", {
    "node:crypto": require("node:crypto"),
    react: require("react"),
    "@/lib/store/context": { requireStoreCan: async () => ({ client, storeId: identity.storeId, storeSegment: identity.storeSegment, user: { id: identity.userId } }) },
    "@/lib/queries/batch": identity.variantQueries
      ? load("../src/lib/queries/batch.ts", { "server-only": {} })
      : { selectAllPages: async () => tables.product_variants ?? ({ data: [], error: failure === "variants" ? { message: "offline" } : null }) },
    "@/lib/store/niches": { variantLabel: String },
    "@/lib/ui/labels": { DOCUMENT_LABELS: {}, formatMonth: String, todayInBrazil: () => "2026-11-06" },
  }).default;
  return Page({ searchParams: Promise.resolve(params) });
}
for (const failure of ["settings", "my_max_installments", "store_effective_fees"]) test(`new proposal blocks submission when ${failure} cannot be read`, async () => {
  const tree = await newApplicationPage(failure);
  assert.equal(nodes(tree, node => node.type === "ApplicationForm").length, 0);
  assert.ok(nodes(tree, node => node.type === "ErrorNote" && node.props.retry).length);
});
for (const origin of ["cliente", "ficha", "retomar"]) test(`unavailable ${origin} never silently becomes a blank proposal`, async () => {
  const tree = await newApplicationPage(null, { [origin]: "00000000-0000-4000-8000-000000000001" });
  assert.equal(nodes(tree, node => node.type === "ApplicationForm").length, 0);
  assert.ok(nodes(tree, node => node.type === "ErrorNote" && node.props.retry).length);
});

test("a fresh proposal remains available with verified configuration", async () => {
  const tree = await newApplicationPage(null);
  const form = nodes(tree, node => node.type === "ApplicationForm")[0];
  assert.ok(form); assert.equal(form.props.maxInstallments, 12); assert.equal(form.props.commissionRateBps, 500);
});

test("the proposal pages variants only for the listed products of the active unit", async () => {
  const products = Array.from({ length: 101 }, (_, index) => ({ id: "product-" + index, name: "Produto " + index, price_cents: 10000, entry_cents: 0, payment_frequency: "monthly" }));
  const variants = Array.from({ length: 20001 }, (_, index) => ({ id: "variant-" + index, product_id: "product-0", attributes: {}, price_cents: null }));
  variants.push({ id: "second-batch", product_id: "product-100", attributes: {}, price_cents: 12345 });
  variants.push({ id: "outside-list", product_id: "outside-list", attributes: {}, price_cents: 12345 });
  const variantQueries = [];
  const tree = await newApplicationPage(null, {}, {
    store_products: { data: products, error: null }, product_variants: { data: variants, error: null },
  }, { storeId: "store-1", userId: "user-1", variantQueries });
  const catalog = nodes(tree, node => node.type === "ApplicationForm")[0].props.products;
  assert.equal(catalog[0].variants.length, 20001);
  assert.equal(catalog[0].variants.at(-1).id, "variant-20000");
  assert.equal(catalog[100].variants[0].id, "second-batch");
  assert.ok(variantQueries.every(query => query.filters.store_id === "store-1" && query.filters.active === true && query.ids.length <= 100 && !query.ids.includes("outside-list")));
  assert.ok(variantQueries.some(query => query.range[0] === 20000));
});
test("opening a public company ficha preserves the company and representative for the tire store", async () => {
  const tree = await newApplicationPage(null, { ficha: "00000000-0000-4000-8000-000000000001" }, {
    pre_applications: { data: { full_name: "Maria Souza QA", cpf: "52998224725", buyer_company: { cnpj: "12ABC34501DE35", legal_name: "Oficina QA LTDA", address: "Rua A, 10" } }, error: null },
  }, { storeId: "store-1", userId: "user-1", storeSegment: "pneus" });
  const form = nodes(tree, node => node.type === "ApplicationForm")[0];
  assert.equal(form.props.allowCompanyBuyer, true);
  assert.equal(form.props.initialValues.buyer_type, "company");
  assert.equal(form.props.initialValues.buyer_cnpj, "12ABC34501DE35");
  assert.equal(form.props.initialValues.buyer_legal_name, "Oficina QA LTDA");
  assert.equal(form.props.initialValues.buyer_address, "Rua A, 10");
  assert.equal(form.props.initialValues.cpf, "52998224725");
});
test("an unavailable selected product cannot silently become a generic proposal", async () => {
  const tree = await newApplicationPage(null, { produto: "00000000-0000-4000-8000-000000000001" });
  assert.equal(nodes(tree, node => node.type === "ApplicationForm").length, 0);
  assert.ok(nodes(tree, node => node.type === "ErrorNote" && node.props.retry).length);
});

const resumedProduct = {
  applications: { data: { id: "00000000-0000-4000-8000-000000000001", status: "draft", request_key: "saved-key", customer_id: "customer-1", product_id: "product-1", variant_id: "variant-1", proposed_sale_amount_cents: 100000, proposed_entry_cents: 0, proposed_installment_count: 6, proposed_payment_frequency: "monthly" }, error: null },
  customers: { data: { full_name: "Cliente de teste", cpf: "12345678901", phone: "11999991234", email: "cliente@example.invalid" }, error: null },
  store_products: { data: [{ id: "product-1", name: "Produto", price_cents: 100000, entry_cents: 0, payment_frequency: "monthly" }], error: null },
  product_variants: { data: [{ id: "variant-1", product_id: "product-1", attributes: {}, price_cents: null }], error: null },
};
for (const [scenario, tables] of [
  ["unread products", { store_products: { data: null, error: { message: "offline" } } }],
  ["unread variants", { product_variants: { data: null, error: { message: "offline" } } }],
  ["unavailable saved product", { store_products: { data: [], error: null } }],
  ["unavailable saved variant", { product_variants: { data: [], error: null } }],
]) test(`resuming preserves the product link after ${scenario}`, async () => {
  const tree = await newApplicationPage(null, { retomar: resumedProduct.applications.data.id }, { ...resumedProduct, ...tables });
  assert.equal(nodes(tree, node => node.type === "ApplicationForm").length, 0);
  assert.ok(nodes(tree, node => node.type === "ErrorNote" && node.props.retry).length);
});
test("resuming a valid product retains its saved product and variant", async () => {
  const tree = await newApplicationPage(null, { retomar: resumedProduct.applications.data.id }, resumedProduct);
  const form = nodes(tree, node => node.type === "ApplicationForm")[0];
  assert.ok(form); assert.equal(form.props.initialValues.product_id, "product-1"); assert.equal(form.props.initialValues.variant_id, "variant-1");
});

test("a late variant page failure leaves a resumed application recoverable", async () => {
  const variants = Array.from({ length: 1001 }, (_, index) => ({
    id: index === 0 ? "variant-1" : "variant-late-" + index,
    product_id: "product-1", attributes: {}, price_cents: null,
  }));
  const variantQueries = [];
  const tree = await newApplicationPage(null, { retomar: resumedProduct.applications.data.id }, {
    ...resumedProduct, product_variants: { data: variants, error: null },
  }, { storeId: "store-1", userId: "user-1", variantQueries, failVariantPage: 1000 });
  assert.ok(variantQueries.some(query => query.range[0] === 1000));
  assert.equal(nodes(tree, node => node.type === "ApplicationForm").length, 0);
  assert.ok(nodes(tree, node => node.type === "ErrorNote" && node.props.retry).length);
});

async function streetHome(equipe, kind = "coordinator") {
  const roles = [];
  const panel = { me: { name: "QA Coordenador", kind, rate_bps: 100, override_bps: 0, seller_rate_bps: 100 }, team: [], forms: [], late: [], commission: { pending_cents: 0, month_cents: 0, paid_cents: 0 } };
  const { queryText } = await import("../src/lib/ui/search-params.mjs");
  const page = load("../src/app/rua/page.tsx", {
    "./oportunidades/customer-field-modules-ui": { FieldModuleNav: "FieldModuleNav" },
    "@/app/actions/field": { coordinatorSaveSeller: async () => { throw new Error("No writes in this test"); } },
    "@/lib/auth/access": { requireRole: async requested => { roles.push(requested); return { client: { rpc: async () => ({ data: panel, error: null }) } }; } },
    "@/lib/ui/search-params.mjs": { queryText },
  }).default;
  return { tree: await page({ searchParams: Promise.resolve({ equipe }) }), roles };
}

test("street team feedback renders safe text for inherited and unknown URL keys", async () => {
  const { renderToStaticMarkup } = require("react-dom/server");
  for (const equipe of ["__proto__", "constructor", "toString", "unknown"]) {
    const { tree } = await streetHome(equipe);
    const feedback = nodes(tree, n => n.props?.role === "status")[0];
    assert.ok(feedback);
    assert.equal(typeof feedback.props.children, "string", equipe);
    assert.match(feedback.props.children, /Não foi possível salvar/);
    assert.doesNotThrow(() => renderToStaticMarkup(feedback));
  }
});

test("street team feedback ignores repeated and missing URL values", async () => {
  for (const equipe of [["ok"], ["ok", "erro"], undefined, ""]) {
    const { tree } = await streetHome(equipe);
    assert.equal(nodes(tree, n => n.props?.role === "status").length, 0);
  }
});

test("street team keeps valid feedback, role checks and coordinator visibility", async () => {
  for (const [equipe, text] of [["ok", /Equipe atualizada/], ["dados", /Confira o nome/], ["outro", /Este e-mail/], ["erro", /Não foi possível/]]) {
    const { tree, roles } = await streetHome(equipe);
    assert.deepEqual(roles, [["field_agent"]]);
    const feedback = nodes(tree, n => n.props?.role === "status")[0];
    assert.match(feedback.props.children, text);
    assert.equal(feedback.props.className.includes("is-bad"), equipe !== "ok");
  }
  const { tree } = await streetHome("ok", "seller");
  assert.equal(nodes(tree, n => n.props?.role === "status").length, 0);
});
async function streetIntakePage(response, params = {}, requestHost = "crediario.example.invalid", receipt) {
  const roles = [], calls = [];
  const { queryText } = await import("../src/lib/ui/search-params.mjs");
  const Page = load("../src/app/rua/nova/page.tsx", {
    zod: require("zod"),
    "next/headers": { headers: async () => new Headers({ "x-forwarded-host": requestHost }), cookies: async () => ({ get: () => receipt && ({ value: receipt }) }) },
    "@/lib/auth/access": { requireRole: async requested => { roles.push(requested); return { user: { id: "agent-qa" }, client: { rpc: async name => { calls.push(name); return response; } } }; } },
    "@/lib/ui/search-params.mjs": { queryText },
    "./field-form": { FieldForm: "FieldForm" },
  }).default;
  return { tree: await Page({ searchParams: Promise.resolve(params) }), roles, calls };
}

for (const [name, response] of [
  ["read failure", { data: null, error: { message: "offline" } }],
  ["missing response", { data: null, error: null }],
  ["malformed response", { data: {}, error: null }],
  ["null store row", { data: [null], error: null }],
  ["incomplete store row", { data: [{ slug: "loja-qa" }], error: null }],
]) test(`street intake keeps a recoverable load state after ${name}`, async () => {
  const { tree, roles } = await streetIntakePage(response);
  assert.deepEqual(roles, [["field_agent"]]);
  assert.equal(nodes(tree, n => n.type === "FieldForm").length, 0);
  assert.ok(nodes(tree, n => n.type === "ErrorNote" && n.props.retry).length);
});

test("street intake distinguishes no partner stores from an unavailable list", async () => {
  const { tree } = await streetIntakePage({ data: [], error: null });
  assert.equal(nodes(tree, n => n.type === "FieldForm").length, 0);
  assert.equal(nodes(tree, n => n.type === "ErrorNote").length, 0);
  assert.ok(nodes(tree, n => typeof n.props?.children === "string" && /Nenhuma loja/.test(n.props.children)).length);
  assert.ok(nodes(tree, n => n.props?.href === "/rua").length);
});

test("street intake keeps the form available with verified partner stores", async () => {
  const stores = [{ slug: "loja-qa", name: "Loja QA", city: null, state: null }];
  const { tree, calls } = await streetIntakePage({ data: stores, error: null });
  assert.deepEqual(calls, ["field_store_list"]);
  assert.deepEqual(nodes(tree, n => n.type === "FieldForm")[0].props.stores, stores);
});

test("street intake never converts incomplete or repeated confirmation into a new blank form", async () => {
  for (const params of [{ referencia: "bad" }, { referencia: "00000000-0000-4000-8000-000000000001" }, { confirmacao: "indisponivel" }]) {
    const { tree, calls } = await streetIntakePage({ data: [], error: null }, params);
    assert.equal(nodes(tree, n => n.type === "FieldForm").length, 0);
    assert.ok(nodes(tree, n => n.type === "ErrorNote").length);
    assert.ok(nodes(tree, n => n.props?.href === "/rua#rua-forms-title").length);
    assert.deepEqual(calls, []);
  }
});

test("street intake drops the old query credentials and keeps valid receipts on the configured store host", async () => {
  const previous = process.env.STORE_HOST;
  process.env.STORE_HOST = "crediario.example.invalid";
  try {
    const token = "a".repeat(43);
    const reference = "00000000-0000-4000-8000-000000000001";
    await assert.rejects(streetIntakePage(null, { ok: "Ana", fotos: token, referencia: reference }), error => error.path === `/rua/nova?referencia=${reference}`);
    const wrongAccount = fieldReceipt.issueFieldReceipt("different-agent", reference, token);
    const denied = await streetIntakePage(null, { referencia: reference }, "foreign.example.invalid", wrongAccount);
    assert.ok(nodes(denied.tree, n => n.type === "ErrorNote").length);
    assert.deepEqual(denied.calls, []);
    const valid = fieldReceipt.issueFieldReceipt("agent-qa", reference, token);
    const created = "2026-11-25T15:30:00+00:00";
    const { tree, calls } = await streetIntakePage({ data: { created_at: created, store_name: "Loja QA", company: true }, error: null },
      { referencia: reference }, "foreign.example.invalid", valid);
    assert.deepEqual(calls, ["upload_session_info"]);
    assert.deepEqual(nodes(tree, n => n.type === "time").map(n => n.props.dateTime), [created]);
    assert.ok(nodes(tree, n => n.type === "p" && typeof n.props.children === "string" && n.props.children.includes("contrato social")).length);
    const photo = nodes(tree, n => n.type === "a" && n.props.href.includes("/enviar/"))[0];
    assert.equal(photo.props.href, `https://crediario.example.invalid/enviar/${token}`);
    const heading = nodes(tree, n => n.type === "h1")[0];
    assert.equal(heading.props.children, "Ficha enviada");
  } finally { if (previous === undefined) delete process.env.STORE_HOST; else process.env.STORE_HOST = previous; }
});

function streetSubmission(response, role = "field_agent", consent = "yes") {
  const effects = { rpc: [], messages: [], paths: [], redirects: [], receipts: [] };
  let reserved = false;
  const action = load("../src/app/actions/field.ts", {
    "node:crypto": require("node:crypto"), zod: require("zod"),
    "@/lib/validation/customer-birth-date": birthDate,
    "next/cache": { revalidatePath: path => effects.paths.push(path) },
    "next/headers": { cookies: async () => ({ set: (...args) => effects.receipts.push(args) }) },
    "next/navigation": { redirect: location => { effects.redirects.push(location); throw Object.assign(new Error("redirect"), { location }); } },
    "@/lib/auth/access": { getAccessContext: async () => ({ user: { id: "agent-qa" }, membership: { active: true, role }, client: {
      rpc: async (name, args) => {
        effects.rpc.push({ name, args });
        if (name === "claim_field_ficha_confirmation") {
          const data = !reserved;
          reserved = true;
          return { data, error: null };
        }
        if (response instanceof Error) throw response;
        return response;
      },
    } }) },
    "@/lib/auth/invite": {},
    "@/lib/messages/welcome": { sendCustomerMessage: async input => effects.messages.push(input) },
    "@/lib/operator/permissions": {},
    "@/lib/supabase/admin": {},
  }).submitFieldForm;
  const values = { store: "loja-qa", full_name: "Cliente Teste", cpf: "529.982.247-25", birth_date: "", phone: "00000000000", email: "qa@example.invalid", postal_code: "01001000", product: "Produto QA", amount: "100,00", consent, submission_token: "A".repeat(43) };
  const form = new FormData();
  for (const [name, value] of Object.entries(values)) form.set(name, value);
  return { run: () => action({}, form), values, effects };
}

for (const [name, response] of [
  ["null outcome", { data: null, error: null }],
  ["malformed outcome", { data: { id: 123 }, error: null }],
  ["array outcome", { data: [], error: null }],
  ["provider failure", { data: null, error: { message: "offline" } }],
  ["rejected transport", new Error("offline")],
]) test(`street submission preserves every entered value after ${name}`, async () => {
  const { run, values, effects } = streetSubmission(response);
  const state = await run();
  assert.equal(state.error, "envio"); assert.deepEqual(state.values, values);
  assert.equal(effects.messages.length, 0); assert.equal(effects.redirects.length, 0);
});

test("street submission preserves specific refusal, consent and role checks", async () => {
  const invalid = streetSubmission({ data: { error: "invalid_cpf" }, error: null });
  assert.equal((await invalid.run()).error, "invalid_cpf"); assert.equal(invalid.effects.messages.length, 0);
  const consent = streetSubmission({ data: null, error: null }, "field_agent", "");
  assert.equal((await consent.run()).error, "consent"); assert.equal(consent.effects.rpc.length, 0);
  const denied = streetSubmission({ data: null, error: null }, "store_admin");
  await assert.rejects(denied.run, error => error.location === "/entrar");
  assert.equal(denied.effects.rpc.length, 0);
});

test("street submission only announces a confirmed UUID and keeps the photo credential out of the URL", async () => {
  const { run, effects } = streetSubmission({ data: { id: "00000000-0000-4000-8000-000000000001", store_name: "Loja QA" }, error: null });
  await assert.rejects(run, error => {
    const url = new URL(error.location, "https://local.test");
    assert.equal(url.pathname, "/rua/nova");
    assert.deepEqual([...url.searchParams.keys()], ["referencia"]);
    assert.equal(url.searchParams.get("referencia"), "00000000-0000-4000-8000-000000000001");
    return true;
  });
  assert.deepEqual(effects.rpc.map(call => call.name), ["submit_field_pre_application", "claim_field_ficha_confirmation"]);
  assert.equal(effects.messages.length, 1);
  assert.deepEqual(effects.paths, ["/rua"]);
  assert.equal(effects.receipts.length, 1);
  await assert.rejects(run, error => error.location.startsWith("/rua/nova?referencia="));
  assert.equal(effects.messages.length, 1);
});

async function streetFormState(error) {
  return load("../src/app/rua/nova/field-form.tsx", {
    react: { useActionState: () => [{ error, values: { cpf: "529.982.247-25", full_name: "Cliente Teste" } }, () => {}, false], useCallback: (callback) => callback, useRef: initial => ({ current: initial }), useEffect() {}, useState: initial => [initial, () => {}] },
    "next/navigation": { useRouter: () => ({ replace() {} }) },
    "@/app/actions/field": { submitFieldForm: () => {} },
    "@/lib/field-queue.mjs": {},
    "@/lib/ui/cep": {}, "@/lib/ui/masks": { maskCpf: String },
    "../buyer-company-form": { FieldBuyerCompany: "FieldBuyerCompany" },
  }).FieldForm({ stores: [{ slug: "loja-qa", name: "Loja QA", city: null, state: null }] });
}

test("street form never renders an inherited error as an object or function", async () => {
  for (const error of ["__proto__", "constructor", "toString"]) {
    const tree = await streetFormState(error);
    const alert = nodes(tree, n => n.props?.role === "alert")[0];
    assert.equal(typeof alert.props.children, "string");
    assert.equal(nodes(tree, n => n.props?.id === "f-cpf")[0].props.value, "529.982.247-25");
  }
});

test("street form reads a fresh sent-forms panel before retrying an unconfirmed submission", async () => {
  for (const error of ["envio", "__proto__", "future_error"]) {
    const tree = await streetFormState(error);
    const link = nodes(tree, n => n.props?.href === "/rua")[0];
    assert.ok(link);
    assert.equal(link.type, "a", "Recovery uses full navigation rather than a potentially cached router page");
    assert.match(nodes(tree, n => n.props?.role === "alert")[0].props.children, /confirmar o envio/);
  }
});async function newApplicationDraftIdentity(identity, params = {}, tables = {}) {
  const tree = await newApplicationPage(null, params, tables, identity);
  return nodes(tree, n => n.type === "ApplicationForm")[0];
}

test("application draft ownership comes from the native store session, never URL identifiers", async () => {
  const a = await newApplicationDraftIdentity({ storeId: "store-a", userId: "user-a" }, { store_id: "foreign-store", user_id: "foreign-user" });
  const b = await newApplicationDraftIdentity({ storeId: "store-a", userId: "user-b" });
  const otherStore = await newApplicationDraftIdentity({ storeId: "store-b", userId: "user-a" });
  assert.equal(typeof a.props.draftStorageKey, "string");
  assert.ok(a.props.draftStorageKey.includes("store-a:user-a"));
  assert.ok(!a.props.draftStorageKey.includes("foreign"));
  assert.notEqual(a.props.draftStorageKey, b.props.draftStorageKey);
  assert.notEqual(a.props.draftStorageKey, otherStore.props.draftStorageKey);
  for (const form of [a, b, otherStore]) assert.equal(form.key, form.props.draftStorageKey);
});

test("switching the loaded application changes form identity and cannot retain the previous customer's client state", async () => {
  const identity = { storeId: "store-a", userId: "user-a" };
  const a = await newApplicationDraftIdentity(identity, { retomar: resumedProduct.applications.data.id }, resumedProduct);
  const other = { ...resumedProduct, applications: { data: { ...resumedProduct.applications.data, request_key: "different-request" }, error: null } };
  const b = await newApplicationDraftIdentity(identity, { retomar: resumedProduct.applications.data.id }, other);
  const blank = await newApplicationDraftIdentity(identity);
  assert.notEqual(a.key, b.key);
  assert.notEqual(a.key, blank.key);
  assert.equal(a.key, a.props.draftStorageKey);
});

async function receivedForms(source = "equipe_rua", origin) {
  const sourceFilters = [];
  const visitDates = [];
  const row = { id: "form-1", status: "new", full_name: "Cliente Teste", cpf: "52998224725", phone: "", product: null, amount_cents: null, created_at: "2026-11-08T12:00:00Z", upload_session_id: null, source, preferred_visit: null };
  const client = { rpc: async () => ({ data: [], error: null }), from(table) {
    const response = { data: table === "pre_applications" ? [row] : [], error: null, count: table === "pre_applications" ? 1 : 0 };
    const query = new Proxy({}, { get: (_, name) => name === "then" ? (resolve, reject) => Promise.resolve(response).then(resolve, reject) : (...args) => {
      if (table === "pre_applications" && name === "eq" && args[0] === "source") sourceFilters.push(args[1]);
      if (table === "store_page_visits" && name === "gte" && args[0] === "day") visitDates.push(args[1]);
      return query;
    } });
    return query;
  } };
  const { queryText } = await import("../src/lib/ui/search-params.mjs");
  const Page = load("../src/app/loja/fichas/page.tsx", {
    "@/lib/ui/search-params.mjs": { queryText },
    "@/lib/store/list-filters": { storeFilterDay, storeListPage, storeContactPhone },
    "@/lib/store/permissions": { storeCan },
    "@/lib/queries/applications": { searchTerm: () => null },
    "@/lib/ui/masks": load("../src/lib/ui/masks.ts"),
    "./bulk-fichas": { BulkFichas: "BulkFichas" },
    "@/app/actions/store-edits": {}, "@/app/actions/store-tools": {},
    "@/lib/store/context": { requireStoreCan: async capability => {
      assert.equal(capability, "propostas_ler");
      return { client, storeId: "store-a", storeName: "Loja QA", membership: { role: "store_admin" } };
    } },
    "@/lib/ui/labels": load("../src/lib/ui/labels.ts", { "../format.ts": format }),
  }).default;
  return { tree: await Page({ searchParams: Promise.resolve({ origem: origin }) }), sourceFilters, visitDates };
}

test("the store can define an unpriced intake without creating a second request", async () => {
  const { tree } = await receivedForms("whatsapp");
  assert.ok(nodes(tree, n => n.props?.children === "Definir condições").length > 0);
  const id = "00000000-0000-4000-8000-000000000001";
  const incoming = await newApplicationDraftIdentity({ storeId: "store-a", userId: "user-a" }, { ficha: id }, {
    pre_applications: { data: { ...resumedProduct.customers.data, product: null, amount_cents: null, status: "opened", upload_session_id: null }, error: null },
  });
  assert.equal(incoming.props.initialRequestKey, id);
  assert.equal(incoming.props.onlineIntake, true);
  assert.equal(incoming.props.initialValues.proposed_sale_amount, undefined);
});

test("the store forms visit window uses the Brazilian date after 21:00", async (t) => {
  t.mock.method(Date, "now", () => Date.parse("2026-11-26T23:30:00-03:00"));
  assert.deepEqual((await receivedForms()).visitDates, ["2026-10-27"]);
});

test("received forms ignore repeated origin filters and retain valid exact sources", async () => {
  for (const origin of [["whatsapp"], ["whatsapp", "instagram"]]) {
    const { tree, sourceFilters } = await receivedForms("equipe_rua", origin);
    assert.deepEqual(sourceFilters, []);
    assert.equal(nodes(tree, n => n.props?.id === "forms-source")[0].props.defaultValue, "");
  }
  const valid = await receivedForms("whatsapp", "  whatsapp  ");
  assert.deepEqual(valid.sourceFilters, ["whatsapp"]);
});

test("received forms treat inherited free-text source names as text, never React objects or functions", async () => {
  for (const source of ["__proto__", "constructor", "toString", "equipe_rua", "feira-local"]) {
    const { tree } = await receivedForms(source);
    const cell = nodes(tree, n => n.type === "td" && n.props["data-label"] === "Recebida")[0];
    assert.ok(cell);
    const label = nodes(cell, n => n.type === "small")[0].props.children;
    assert.equal(typeof label, "string", source);
    if (source === "equipe_rua") assert.equal(label, "equipe de rua");
    if (source === "feira-local") assert.equal(label, "feira local");
  }
});
test("a customer and an incoming form have separate local drafts and unused URL origins cannot change the scope", async () => {
  const identity = { storeId: "store-a", userId: "user-a" };
  const id = "00000000-0000-4000-8000-000000000001";
  const customer = await newApplicationDraftIdentity(identity, { cliente: id }, { customers: resumedProduct.customers });
  const incoming = await newApplicationDraftIdentity(identity, { ficha: id }, { pre_applications: { data: { ...resumedProduct.customers.data, product: null, amount_cents: null, upload_session_id: null }, error: null } });
  const unused = await newApplicationDraftIdentity(identity, { cliente: id, ficha: "00000000-0000-4000-8000-000000000002" }, { customers: resumedProduct.customers });
  assert.notEqual(customer.key, incoming.key);
  assert.equal(customer.key, unused.key);
});
test("quick CPF lookup isolates customers without exposing the CPF in the draft key", async () => {
  const identity = { storeId: "store-a", userId: "user-a" };
  const a = await newApplicationDraftIdentity(identity, { ref: documentRef.sealDocument("52998224725") });
  const b = await newApplicationDraftIdentity(identity, { ref: documentRef.sealDocument("11144477735") });
  const blank = await newApplicationDraftIdentity(identity);
  assert.notEqual(a.key, b.key);
  assert.notEqual(a.key, blank.key);
  assert.ok(!a.props.draftStorageKey.includes("52998224725"));
  assert.equal(a.props.initialValues.cpf, "52998224725");
  // An old link with the CPF in the URL moves to the opaque reference, keeping the other values.
  await assert.rejects(newApplicationDraftIdentity(identity, { cpf: "52998224725", valor: "100" }), (error) => /^\/loja\/solicitacoes\/nova\?valor=100&ref=[A-Za-z0-9_-]+$/.test(error.path) && !error.path.includes("52998224725"));
  const repeated = await newApplicationDraftIdentity(identity, { ref: [documentRef.sealDocument("52998224725")] });
  assert.equal(repeated.key, blank.key);
  assert.equal(repeated.props.initialValues?.cpf, undefined);
});
