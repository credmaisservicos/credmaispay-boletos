import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import ts from "typescript";
import * as terms from "../src/lib/billing/payment-terms.ts";
import { parseMoneyCents } from "../src/lib/ui/money.ts";
import { storeCan } from "../src/lib/store/permissions.ts";
import { storeQueryText, storeListPage, storeFilterDay, storeContactPhone } from "../src/lib/store/list-filters.ts";
import { trainingScore } from "../src/lib/store/training.ts";
import { publicStoreLink } from "../src/lib/store/public-link.ts";

const require = createRequire(import.meta.url);
const components = new Proxy({}, { get: (_, name) => name === "__esModule" ? true : String(name) });
function load(path, overrides = {}) {
  const source = readFileSync(new URL(path, import.meta.url), "utf8");
  const output = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  const module = { exports: {} };
  new Function("require", "module", "exports", output)(name => {
    if (Object.hasOwn(overrides, name)) return overrides[name];
    if (name === "react/jsx-runtime") return require(name);
    if (name === "next/link") return { __esModule: true, default: "Link" };
    if (name === "lucide-react" || name.startsWith("@/components/")) return components;
    if (name === "@/lib/billing/payment-terms") return terms;
    if (name === "@/lib/ui/money") return { parseMoneyCents };
    if (name === "@/lib/ui/labels") return { formatCents: String, formatDateTime: String };
    throw new Error(`Unexpected import: ${name}`);
  }, module, module.exports);
  return module.exports;
}
function nodes(tree, predicate) {
  if (Array.isArray(tree)) return tree.flatMap(item => nodes(item, predicate));
  if (!tree || typeof tree !== "object") return [];
  return [...(predicate(tree) ? [tree] : []), ...nodes(tree.props?.children, predicate)];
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
    "./simulator": { Simulator: "Simulator" },
  }).default;
  return { tree: await page({ searchParams: Promise.resolve({}) }), gates };
}

test("simulator page requires the selling capability", async () => {
  const { gates } = await simulatorPage();
  assert.deepEqual(gates, ["vender"]);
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
  const Simulator = load("../src/app/loja/simulador/simulator.tsx", { react: { useMemo: callback => callback(), useState: value => [value, () => {}] } }).Simulator;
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
    "@/lib/ui/search-params.mjs": { queryText: storeQueryText },
  }).SearchResults;
  const tree = await SearchResults({ client: {}, area: "store", query: ["um", "dois"] });
  assert.equal(nodes(tree, node => node.type === "input" && node.props.name === "q")[0].props.defaultValue, "");
});
test("global search read failure never claims no results", async () => {
  const query = new Proxy({}, { get: (_, key) => key === "then" ? resolve => resolve({ data: null, error: { message: "offline" } }) : () => query });
  const SearchResults = load("../src/components/search-results.tsx", {
    "@/lib/queries/batch": { selectByIds: async () => ({ data: [], error: null }) },
    "@/lib/ui/search-params.mjs": { queryText: storeQueryText },
  }).SearchResults;
  const tree = await SearchResults({ client: { from: () => query }, area: "store", query: "Maria" });
  assert.ok(nodes(tree, node => node.type === "ErrorNote" && node.props.retry).length);
  assert.equal(nodes(tree, node => node.props?.className === "empty-state").length, 0);
});
test("preapproval filters reject inherited keys before querying", async () => {
  let selected;
  const Page = load("../src/app/operador/pre-aprovados/page.tsx", {
    "@/lib/operator/context": { requireOperator: async () => ({ client: { rpc: async (_name, args) => { selected = args.p_filter; return { data: [], error: null }; } }, membership: { operator_role: "admin" } }) },
    "@/lib/operator/permissions": { operatorCan: () => true },
    "@/app/actions/preapprovals": {},
    "@/lib/ui/labels": { todayInBrazil: () => "2026-11-06", formatCents: String, formatCpf: String, formatDateTime: String, formatDay: String },
    "@/lib/ui/search-params.mjs": { queryText: storeQueryText },
  }).default;
  await Page({ searchParams: Promise.resolve({ filtro: "__proto__" }) });
  assert.equal(selected, "active");
});
for (const fail of ["authors", "changes"]) test(`settings history keeps a recoverable section on ${fail} read failure`, async () => {
  const response = { data: fail === "changes" ? null : [{ id: "change-1", actor_id: "person-1", created_at: "2026-11-01T12:00:00Z", details: {} }], error: fail === "changes" ? { message: "offline" } : null };
  const query = new Proxy({}, { get: (_, key) => key === "then" ? resolve => resolve(response) : () => query });
  const Page = load("../src/app/operador/configuracoes/historico/page.tsx", {
    "@/lib/operator/context": { requireOperatorPermission: async () => ({ client: { from: () => query, rpc: async () => ({ data: null, error: { message: "offline" } }) } }) },
    "@/lib/operator/setting-labels": { SETTING_LABELS: {}, settingValue: String, settingsDifferences: () => [["commission", { de: 500, para: 400 }]] },
    "../settings-page-heading": { SettingsPageHeading: "SettingsPageHeading" },
  }).default;
  const tree = await Page();
  assert.ok(nodes(tree, node => node.type === "ErrorNote" && node.props.retry).length);
  if (fail === "authors") assert.equal(nodes(tree, node => node.type === "li").length, 1);
});

async function newApplicationPage(failure, params = {}, tables = {}) {
  const responses = {
    platform_settings: { data: settings, error: failure === "settings" ? { message: "offline" } : null },
    store_products: { data: [], error: failure === "products" ? { message: "offline" } : null },
    ...tables,
  };
  const client = {
    from(table) { const response = responses[table] ?? { data: null, error: null }; const query = new Proxy({}, { get: (_, key) => key === "then" ? (resolve, reject) => Promise.resolve(response).then(resolve, reject) : () => query }); return query; },
    rpc(name) { const response = { data: name === "my_max_installments" ? 12 : { commission_rate_bps: 500 }, error: failure === name ? { message: "offline" } : null }; return Object.assign(Promise.resolve(response), { maybeSingle: () => Promise.resolve(response) }); },
  };
  const Page = load("../src/app/loja/solicitacoes/nova/page.tsx", {
    react: require("react"),
    "@/lib/store/context": { requireStoreCan: async () => ({ client, storeId: "store-1" }) },
    "@/lib/queries/batch": { selectAllPages: async () => tables.product_variants ?? ({ data: [], error: failure === "variants" ? { message: "offline" } : null }) },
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

async function streetHome(equipe, kind = "coordinator") {
  const roles = [];
  const panel = { me: { name: "QA Coordenador", kind, rate_bps: 100, override_bps: 0, seller_rate_bps: 100 }, team: [], forms: [], late: [], commission: { pending_cents: 0, month_cents: 0, paid_cents: 0 } };
  const { queryText } = await import("../src/lib/ui/search-params.mjs");
  const page = load("../src/app/rua/page.tsx", {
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