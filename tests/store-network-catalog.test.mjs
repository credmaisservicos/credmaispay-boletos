import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { z } from "zod";
import { loadTs } from "./_ts-module.mjs";

const id = index => `12345678-0000-4000-8000-${String(index).padStart(12, "0")}`;
const branch = id(1), product = id(2), extraProduct = id(3);

function makePublish({ preview = false, error = null, data = { created: 2, updated: 0 } } = {}) {
  const calls = [], refreshed = [], capabilities = [];
  const { publishNetworkCatalog } = loadTs("src/app/actions/network-catalog.ts", {
    zod: { z }, "@/lib/preview/client": { isPreviewMode: () => preview },
    "next/cache": { revalidatePath: path => refreshed.push(path) },
    "next/navigation": { redirect: path => { throw new Error(path); } },
    "@/lib/store/context": { requireStoreCan: async capability => {
      capabilities.push(capability);
      return { client: { rpc: async (name, args) => { calls.push({ name, args }); return { data, error }; } } };
    } },
  });
  return { calls, refreshed, capabilities, publish({ destination = branch, items = [product, extraProduct], price = "matrix" } = {}) {
    const form = new FormData();
    form.set("filial", destination);
    form.set("preco", price);
    for (const item of items) form.append("produto", item);
    return publishNetworkCatalog(form);
  } };
}

test("network publication passes an explicit authorized capability, destination and unique products", async () => {
  const flow = makePublish();
  await assert.rejects(flow.publish({ items: [product, product, extraProduct] }), /novos=2&reaplicados=0/);
  assert.deepEqual(flow.capabilities, ["produtos_editar"]);
  assert.deepEqual(flow.calls, [{ name: "publish_store_network_catalog", args: {
    p_branch_id: branch, p_product_ids: [product, extraProduct], p_price_editable: false,
  } }]);
  assert.deepEqual(flow.refreshed, ["/loja/produtos", "/unidades/catalogo"]);
  const editable = makePublish();
  await assert.rejects(editable.publish({ price: "branch" }), /novos=2/);
  assert.equal(editable.calls[0].args.p_price_editable, true);
});

test("empty, oversized, forged and preview selections stop before the publication RPC", async () => {
  const flow = makePublish();
  for (const options of [{ items: [] }, { items: Array.from({ length: 51 }, (_, index) => id(index + 4)) },
    { destination: "all" }, { items: ["all"] }, { price: "" }]) {
    await assert.rejects(flow.publish(options), /erro=selecao/);
  }
  assert.deepEqual(flow.calls, []);
  const demo = makePublish({ preview: true });
  await assert.rejects(demo.publish(), /erro=previa/);
  assert.deepEqual(demo.calls, []);
});

test("a wrong unit, duplicate SKU, term conflict or incomplete receipt never looks like a successful copy", async () => {
  for (const [code, redirect] of [["42501", "acesso"], ["23505", "sku"], ["22023", "catalogo"], [null, "publicar"]]) {
    const flow = makePublish({ error: code ? { code } : null, data: null });
    await assert.rejects(flow.publish(), new RegExp(`erro=${redirect}`));
    assert.deepEqual(flow.refreshed, []);
  }
});

test("branch catalog hides quick pricing and disables the locked price fields in the full editor", () => {
  const read = file => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
  const catalog = read("src/app/loja/produtos/page.tsx");
  assert.match(catalog, /canEdit && \(!product\.network_source_product_id \|\| product\.network_price_editable\) && <ModalAction label="Alterar preço"/);
  assert.match(catalog, /<form action=\{updateProductPrice\}[^>]*>[\s\S]*?<MoneyInput[^>]+name="price" required/);
  const form = read("src/app/loja/produtos/product-form.tsx");
  for (const formId of ["p-price", "p-entry", "v-"]) {
    assert.ok(form.split("\n").find(line => line.includes(formId) && line.includes("readOnly={networkPriceLocked}")));
  }
  assert.match(read("src/app/unidades/catalogo/page.tsx"), /unit\.is_head_office && unit\.store_id === storeId/);
});
