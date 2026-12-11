import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";
import { loadTs } from "./_ts-module.mjs";

const require = createRequire(import.meta.url);
const productId = "00000000-0000-4000-8000-000000000001";
const historicalId = "00000000-0000-4000-8000-000000000002";
const historicalVariantId = "00000000-0000-4000-8000-000000000003";
const redirect = (path) => { throw Object.assign(new Error("redirect"), { path }); };

function setupActions({ error = null, status = 200, allow = true, throws = false } = {}) {
  const calls = [];
  const context = {
    membership: { active: true, role: "store_admin", store_id: "unit" },
    client: { rpc: async (name, args) => { calls.push({ name, args });
      if (throws) throw new Error("Request interrupted");
      return { error, status }; } },
  };
  const actions = loadTs("src/app/actions/products.ts", {
    "next/cache": { revalidatePath: () => {} },
    "next/navigation": { redirect, unstable_rethrow: (error) => { if (error.path) throw error; } },
    "zod": require("zod"),
    "@/lib/auth/access": { getAccessContext: async () => context },
    "@/lib/store/niches": { UNIT_KEYS: ["un"] },
    "@/lib/store/permissions": { storeCan: (_member, capability) => allow && capability === "estoque_movimentar" },
  });
  const form = new FormData();
  form.set("item", productId);
  form.set("reason", "perda");
  form.set("quantity", "3");
  form.set("note", "  Avaria na vitrine  ");
  form.set("filtro_produto", productId);
  form.set("filtro_motivo", "perda");
  return { actions, form, calls };
}

test("the stock form preserves all input after a rejected movement and keeps the note in the response", async () => {
  const { actions, form, calls } = setupActions({ error: { code: "P0001", message: "variant required" } });
  assert.deepEqual(await actions.adjustStockFromForm({}, form), {
    error: "variacao", values: { item: productId, reason: "perda", quantity: "3", note: "  Avaria na vitrine  " },
  });
  assert.equal(calls[0].args.p_delta, -3);
  assert.equal(calls[0].args.p_note, "Avaria na vitrine");
});

test("a successful movement preserves history filters, and the quick action retains its redirect contract", async () => {
  const { actions, form } = setupActions();
  await assert.rejects(actions.adjustStockFromForm({}, form), ({ path }) => {
    const url = new URL(path, "http://localhost");
    assert.equal(url.pathname, "/loja/produtos/estoque");
    assert.deepEqual(Object.fromEntries(url.searchParams), { movimentado: "1", produto: productId, motivo: "perda" });
    return true;
  });
  form.set("back", "lista");
  await assert.rejects(actions.adjustStock(form), ({ path }) => path === "/loja/produtos?movimentado=1");
});

test("the stock action checks movement permission before writing", async () => {
  const { actions, form, calls } = setupActions({ allow: false });
  await assert.rejects(actions.adjustStockFromForm({}, form), ({ path }) => path === "/acesso-negado");
  assert.deepEqual(calls, []);
});

function setupPage({ cap = "", exact = false, missing = false, canMove = true } = {}) {
  const react = require("react");
  const read = [];
  const components = Object.fromEntries([
    ["@/components/store/list-controls", ["StoreActiveFilters", "StoreResultSummary"]],
    ["@/components/action-menu", ["ActionMenu"]],
    ["@/components/confirm-action", ["ConfirmAction"]],
    ["@/components/operator/count-up", ["CountUp"]],
    ["@/components/ui", ["ErrorNote"]],
    ["@/components/ui/data-table", ["DataTable"]],
    ["@/components/store/store-toast", ["StoreToast"]],
    ["@/components/store/store-crumb", ["StoreCrumb"]],
    ["@/components/store/empty-guide", ["EmptyGuide"]],
    ["@/components/list-pagination", ["ListPagination"]],
    ["lucide-react", ["Boxes"]],
  ].map(([path, names]) => [path, Object.fromEntries(names.map((name) => [name,
    ({ children, value }) => react.createElement(name === "DataTable" ? "table" : "span", {}, children ?? value)
  ]))]));
  components["@/components/chronicle/page-header"] = loadTs("src/components/chronicle/page-header.tsx", {
    "react/jsx-runtime": require("react/jsx-runtime"),
  });
  const products = Array.from({ length: 501 }, (_, index) => ({
    id: index === 500 ? productId : "product-" + index, name: "Produto " + (index + 1), sku: null, barcode: null,
    active: true, stock_qty: 2, min_stock: 0,
  }));
  const movements = [{
    id: "movement-id", product_id: historicalId, variant_id: historicalVariantId, delta: 3, reason: "entrada",
    created_at: "2026-11-28T12:00:00Z",
  }];
  const client = { from(table) {
    const filter = {};
    const rows = { store_products: products, product_variants: [], stock_movements: movements, stock_transfers: [] };
    const cursor = {
      select() { return this; }, eq(key, value) { filter[key] = value; return this; }, order() { return this; },
      in() { return Promise.resolve({ data: [], error: null }); },
      range(from, to) {
        read.push({ table, filter, from, to });
        const data = from === 20_000 && cap === table && !exact ? [{}] : rows[table].slice(from, to + 1);
        return Promise.resolve({ data, error: null, count: rows[table].length });
      },
    };
    return cursor;
  } };
  const page = loadTs("src/app/loja/produtos/estoque/page.tsx", {
    ...components,
    "react/jsx-runtime": require("react/jsx-runtime"),
    "next/link": { default: ({ href, children }) => react.createElement("a", { href }, children) },
    "@/lib/store/list-filters": { storeListPage: () => 1 },
    "@/lib/store/context": { requireStoreCan: async (capability) => {
      assert.equal(capability, "estoque_ler");
      return { client, storeId: "unit", membership: { role: "store_staff" } };
    } },
    "@/lib/store/permissions": { storeCan: (_member, capability) => canMove && capability === "estoque_movimentar" },
    "@/lib/store/niches": { variantLabel: ({ tamanho }) => tamanho },
    "@/lib/ui/labels": { formatDateTime: (value) => value },
    "@/lib/queries/batch": {
      selectAllPages: async (page) => {
        const before = read.length;
        const result = await page(0, 999);
        const table = read[before].table;
        return { ...result, truncated: table === cap, error: missing && table === "product_variants" ? {} : null };
      },
      selectByIds: async (_client, table, _columns, ids, _column, filters) => {
        assert.deepEqual(filters, { store_id: "unit" });
        assert.deepEqual(ids.filter(Boolean), [table === "store_products" ? historicalId : historicalVariantId]);
        return { error: null, data: table === "store_products"
          ? [{ id: historicalId, name: "Produto de estoque desativado" }]
          : [{ id: historicalVariantId, attributes: { tamanho: "Grande" } }] };
      },
    },
    "@/components/ui/list-toolbar": { ListToolbar: ({ filters }) => react.createElement("form", {}, filters) },
    "./stock-form": { StockMovementForm: ({ groups }) => react.createElement("form", { id: "stock-action" },
      groups.map(({ options }) => react.createElement("span", { key: options[0].value }, options[0].label))) },
  });
  return { read, render: async () => require("react-dom/server").renderToStaticMarkup(
    await page.default({ searchParams: Promise.resolve({}) }),
  ) };
}

test("stock can select a product beyond row 500 and labels an inactive variation in the history", async () => {
  const { render, read } = setupPage();
  const html = await render();
  assert.match(html, /501 produtos ativos/);
  assert.match(html, /Produto 501 \(estoque 2\)/);
  assert.match(html, /Produto de estoque desativado · Grande/);
  assert.deepEqual(read.filter(({ table }) => table !== "stock_movements" && table !== "stock_transfers").map(({ filter }) => filter), [
    { store_id: "unit", track_stock: true }, { store_id: "unit", active: true, "store_products.active": true, "store_products.track_stock": true },
  ]);
});

test("an incomplete stock read stops balances and the movement form, while preserving the history", async () => {
  for (const options of [{ cap: "store_products" }, { cap: "product_variants" }, { missing: true }]) {
    const html = await setupPage(options).render();
    assert.match(html, /Saldo indisponível para conferência/);
    assert.doesNotMatch(html, /id="stock-action"/);
    assert.match(html, /Produto de estoque desativado · Grande/);
  }
});

test("stock remains available when the last full batch has no rows after it", async () => {
  const { render, read } = setupPage({ cap: "store_products", exact: true });
  assert.match(await render(), /id="stock-action"/);
  assert.ok(read.some(({ table, from, to }) => table === "store_products" && from === 20_000 && to === 20_000));
});

test("a connection failure preserves the stock form and asks it to verify the history", async () => {
  for (const [status, code] of [[0, ""], [502, "gateway"], [503, "gateway"], [504, "gateway"]]) {
    const { actions, form } = setupActions({ status, error: { code, message: "Request interrupted" } });
    assert.equal((await actions.adjustStockFromForm({}, form)).error, "conexao");
    form.set("back", "lista");
    await assert.rejects(actions.adjustStock(form), ({ path }) => path === "/loja/produtos?erro=1");
  }
  const { actions, form } = setupActions({ throws: true });
  const state = await actions.adjustStockFromForm({}, form);
  assert.equal(state.error, "conexao");
  assert.equal(state.values.note, "  Avaria na vitrine  ");
});

test("a stock read-only profile sees the history but has no movement form", async () => {
  const html = await setupPage({ canMove: false }).render();
  assert.match(html, /Seu perfil pode consultar o estoque/);
  assert.doesNotMatch(html, /id="stock-action"/);
});
