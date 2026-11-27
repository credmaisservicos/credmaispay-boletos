import assert from "node:assert/strict";
import test from "node:test";
import * as terms from "../src/lib/billing/payment-terms.ts";
import * as catalogFields from "../src/lib/store/catalog-fields.ts";
import * as niches from "../src/lib/store/niches.ts";
import { parseMoneyCents } from "../src/lib/ui/money.ts";
import { loadTs } from "./_ts-module.mjs";

const productId = "80e3096e-f55c-4324-badc-290a86de769a";
const variantId = "77752727-681d-47ff-80de-3696559e793c";
const storeId = "e4dbe8d5-9ad8-43e9-9090-bd1b20755fe2";
const jsx = (type, props, key) => ({ type, props, key });
const runtime = { jsx, jsxs: jsx, Fragment: "fragment" };
const nodes = tree => Array.isArray(tree) ? tree.flatMap(nodes) : tree?.props ? [tree, ...nodes(tree.props.children)] : [];
const field = (tree, id) => tree.find(node => node.props.id === id);
const { MoneyInput } = loadTs("src/components/ui/money-input.tsx", {
  "react/jsx-runtime": runtime,
  "@/lib/ui/money": { parseMoneyCents },
});

async function pageProps(segment, product = null, variants = []) {
  const readyProduct = { id: productId, kind: "product", unit: "un", name: "Produto de teste", price_cents: "12500", entry_cents: "0", cost_cents: null, installment_count: 6, payment_frequency: "monthly", ...product };
  const tables = { stores: { segment }, store_products: readyProduct, product_variants: variants };
  const client = {
    from(table) {
      return { select() { return this; }, eq() { return this; }, maybeSingle: async () => ({ data: tables[table] }), order: async () => ({ data: tables[table] }) };
    },
    rpc: async () => ({ data: 12 }),
  };
  const overrides = {
    "react/jsx-runtime": runtime,
    "@/lib/store/context": { requireStoreCan: async () => ({ client, membership: {}, storeId }) },
    "@/lib/store/permissions": { storeCan: () => true },
    "@/lib/store/catalog-fields": catalogFields,
    "@/lib/store/niches": niches,
    "@/app/loja/produtos/product-form": { ProductForm: "product-form" },
  };
  const path = product ? "src/app/loja/produtos/[id]/page.tsx" : "src/app/loja/produtos/novo/page.tsx";
  const { default: Page } = loadTs(path, overrides);
  const result = await Page({ params: Promise.resolve({ id: productId }), searchParams: Promise.resolve({}) });
  return nodes(result).find(node => node.type === "product-form").props;
}

function productForm() {
  const state = [];
  let cursor = 0;
  const { ProductForm } = loadTs("src/app/loja/produtos/product-form.tsx", {
    "react/jsx-runtime": runtime,
    react: {
      useActionState: () => [{}, () => {}, false], useEffect: () => {}, useRef: value => ({ current: value }),
      useState(initial) {
        const index = cursor++;
        if (!(index in state)) state[index] = initial;
        return [state[index], update => { state[index] = typeof update === "function" ? update(state[index]) : update; }];
      },
    },
    "@/lib/billing/payment-terms": terms,
    "@/lib/ui/money": { parseMoneyCents },
    "@/components/ui/money-input": { MoneyInput },
    "@/lib/store/catalog-fields": catalogFields,
    get "@/lib/store/niches"() { throw new Error("The client must not import the full catalog at runtime"); },
  });
  return props => {
    cursor = 0;
    return nodes(ProductForm(props));
  };
}

test("the registration and editor serialize only optics definitions to the locked store", async () => {
  for (const product of [null, { niche: "roupas" }]) {
    const props = await pageProps("otica", product);
    assert.equal(props.defaultNiche, "otica");
    assert.deepEqual(props.niches, { otica: niches.NICHES.otica });
    const tree = productForm()(props);
    const control = field(tree, "p-niche");
    assert.equal(control.type, "input");
    assert.equal(control.props.readOnly, true);
    assert.equal(tree.find(node => node.props.name === "niche").props.value, "otica");
    assert.ok(field(tree, "p-attr-material"));
    assert.equal(field(tree, "p-attr-medida_pneu"), undefined);
  }
});

test("new tire stores start with tire fields and can still select the current catalog niches", async () => {
  const props = await pageProps("pneus");
  assert.equal(props.defaultNiche, "pneus");
  assert.deepEqual(Object.keys(props.niches), [...niches.NICHE_KEYS]);
  const render = productForm();
  const tree = render(props);
  const control = field(tree, "p-niche");
  assert.equal(control.props.value, "pneus");
  assert.ok(field(tree, "p-attr-medida_pneu"));
  assert.ok(nodes(field(tree, "p-category")).some(node => node.type === "option" && node.props.children === "Pneus"));
  assert.deepEqual(nodes(control).filter(node => node.type === "option").map(node => node.props.value), ["", ...niches.NICHE_KEYS]);
  control.props.onChange({ target: { value: "calcados" } });
  const changed = render(props);
  assert.equal(field(changed, "p-niche").props.value, "calcados");
  assert.equal(field(changed, "p-unit").props.value, "par");
  assert.equal(field(changed, "p-attr-medida_pneu"), undefined);
});

test("editor keeps the item's niche, existing attributes, variants and legacy basic fields", async () => {
  const props = await pageProps("pneus", { niche: "roupas", category: "Camiseta", attributes: { tecido: "Algodão" } }, [
    { id: variantId, attributes: { tamanho: "P", cor: "Preto" }, sku: "TAMANHO-P", price_cents: "14000", stock_qty: 2 },
  ]);
  assert.equal(props.defaultNiche, null);
  assert.deepEqual(Object.keys(props.niches), [...niches.NICHE_KEYS]);
  const tree = productForm()(props);
  assert.equal(field(tree, "p-niche").props.value, "roupas");
  assert.equal(field(tree, "p-category").props.value, "Camiseta");
  assert.equal(field(tree, "p-attr-tecido").props.value, "Algodão");
  assert.equal(field(tree, `v-${variantId}-tamanho`).props.value, "P");
  assert.equal(field(tree, `v-${variantId}-price`).props.value, "140,00");
  for (const niche of [null, "legacy"]) {
    const legacy = productForm()(await pageProps("pneus", { niche, category: "Categoria anterior" }));
    assert.equal(field(legacy, "p-niche").props.value, "");
    assert.equal(field(legacy, "p-category").type, "input");
    assert.equal(field(legacy, "p-category").props.value, "Categoria anterior");
  }
});

test("catalog money fields preserve optional cost, localized price, and matrix locks", async () => {
  const props = await pageProps("pneus", { niche: "roupas", cost_cents: null }, [
    { id: variantId, attributes: { tamanho: "P", cor: "Preto" }, sku: "TAMANHO-P", price_cents: null, stock_qty: 2 },
  ]);
  const render = productForm();
  const tree = render({ ...props, networkPriceLocked: true });
  for (const id of ["p-price", "p-entry", `v-${variantId}-price`]) {
    const control = field(tree, id);
    assert.equal(control.type, MoneyInput);
    assert.equal(control.props.readOnly, true);
  }
  assert.equal(field(tree, "p-price").props.required, true);
  assert.equal(field(tree, "p-entry").props.value, "0,00");
  assert.equal(field(tree, `v-${variantId}-price`).props.value, "");
  assert.equal(field(tree, "p-cost").props.defaultValue, "");
  const costFree = productForm()({ ...props, product: { ...props.product, cost_cents: 0 } });
  assert.equal(field(costFree, "p-cost").props.defaultValue, "0,00");
  const editable = productForm();
  const edit = editable(props);
  const price = MoneyInput(field(edit, "p-price").props);
  const currentTarget = { value: "1.500,05", setCustomValidity: message => assert.equal(message, "") };
  price.props.onChange({ target: currentTarget, currentTarget });
  assert.equal(field(editable(props), "p-price").props.value, "1.500,05");
});
