import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { z } from "zod";
import { loadTs } from "./_ts-module.mjs";

const adjustment = loadTs("src/lib/store/product-price-adjustment.ts");
const product = "12345678-0000-4000-8000-000000000002";
const items = [{ id: product, expected_cents: 10001 }];

function flow({ error = null, data = { updated: 1 }, preview = false } = {}) {
  const checked = [], calls = [], paths = [];
  const handler = loadTs("src/app/actions/bulk-product-prices.ts", {
    zod: { z }, "@/lib/store/product-price-adjustment": adjustment, "@/lib/preview/client": { isPreviewMode: () => preview },
    "@/lib/store/context": { requireStoreCan: async access => {
      checked.push(access);
      return { client: { rpc: async (name, args) => { calls.push({ name, args }); return { error, data }; } } };
    } },
    "next/cache": { revalidatePath: path => paths.push(path) },
    "next/navigation": { redirect: path => { throw new Error(path); } },
  });
  return { checked, calls, paths, run(overrides = {}) {
    const form = new FormData();
    for (const [key, value] of Object.entries({ adjustment_bps: "125", selection: JSON.stringify(items), ...overrides })) form.set(key, value);
    return handler.applyBulkProductPrices(form);
  } };
}

test("the preview accepts Brazilian fractions and rounds positive product cents exactly like the database", () => {
  assert.equal(adjustment.parsePriceAdjustment("+1,25"), 125);
  assert.equal(adjustment.parsePriceAdjustment("-2.01"), -201);
  assert.equal(adjustment.parsePriceAdjustment("-99,99"), -9999);
  for (const text of ["-100", "0", "0,01%", "1e3", "0,001", "21474836,48"]) assert.equal(adjustment.parsePriceAdjustment(text), null);
  assert.equal(adjustment.adjustedProductPrice(10001, 125), 10126);
  assert.equal(adjustment.adjustedProductPrice(1, 5000), 2);
  assert.equal(adjustment.adjustedProductPrice(99999999999, -1), 99989999999);
  assert.equal(adjustment.adjustedProductPrice(99999999999, 1), 100009999999);
});

test("the server submits the reviewed prices and the integer percentage under the current unit capabilities", async () => {
  const request = flow();
  await assert.rejects(request.run(), /\/loja\/produtos\/precos\?atualizados=1/);
  assert.deepEqual(request.checked, [["produtos_ler", "produtos_editar"]]);
  assert.deepEqual(request.calls, [{ name: "adjust_store_product_prices", args: { p_adjustment_bps: 125, p_items: items } }]);
  assert.deepEqual(request.paths, ["/loja/produtos", "/loja/produtos/precos"]);
});

test("static invalid input and preview are blocked, and stale, locked and invalid batches get distinct feedback", async () => {
  const request = flow();
  for (const input of [{ adjustment_bps: "0" }, { selection: "bad" }, { selection: "[]" }, { selection: JSON.stringify([...items, ...items]) }]) {
    await assert.rejects(request.run(input), /erro=selecao/);
  }
  assert.deepEqual(request.calls, []);
  const preview = flow({ preview: true });
  await assert.rejects(preview.run(), /erro=previa/);
  assert.deepEqual(preview.calls, []);
  for (const [code, expected] of [["P0D04", "matriz"], ["P0D05", "atualizar"], ["42501", "acesso"], ["22023", "limite"]]) {
    const failed = flow({ error: { code } });
    await assert.rejects(failed.run(), new RegExp(`erro=${expected}`));
    assert.deepEqual(failed.paths, []);
  }
});

test("the current unit catalog disables inherited locked rows and shows the exact old and proposed values", () => {
  const read = path => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
  assert.match(read("src/app/loja/produtos/precos/page.tsx"), /\.eq\("store_id", storeId\)/);
  assert.match(read("src/app/loja/produtos/precos/price-adjustment-form.tsx"), /disabled=\{product\.locked\}[\s\S]*?formatCents\(product\.price_cents\)[\s\S]*?formatCents\(next\)/);
});
