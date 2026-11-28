import assert from "node:assert/strict";
import test from "node:test";
import { queryText } from "../src/lib/ui/search-params.mjs";
import { loadTs } from "./_ts-module.mjs";

const catalog = loadTs("src/lib/store/catalog-page.ts", { "@/lib/ui/search-params.mjs": { queryText } });

test("catalog search drops an incomplete surrogate at the length limit", () => {
  assert.equal(catalog.catalogSearchText("A".repeat(79) + "💟", 80), "A".repeat(79));
  assert.equal(catalog.catalogSearchText("A".repeat(78) + "💟", 80), "A".repeat(78) + "💟");
  assert.equal(catalog.catalogSearchText(["foo", "bar"], 80), "");
});

test("preview preserves scoped products, literal tire filters and pagination", () => {
  const table = {
    stores: [{ id: "mine", segment: "pneus" }, { id: "other" }],
    store_products: [
      ...Array.from({ length: 25 }, (_, index) => ({ id: "a" + String(index).padStart(2, "0"),
        store_id: "mine", name: "Produto " + String(index).padStart(2, "0"), kind: "product", active: true, stock_qty: 10, min_stock: 1 })),
      { id: "tire", store_id: "mine", name: "Pneu %_ QA", kind: "product", niche: "pneus", active: true, track_stock: true,
        stock_qty: 10, min_stock: 3, attributes: { medida_pneu: "205/55 R16", aplicacao: "Passeio" } },
      { id: "foreign", store_id: "other", name: "Outra unidade", kind: "product", active: true },
    ],
    product_variants: [
      { store_id: "mine", product_id: "tire", stock_qty: 2, active: true, price_cents: 10000 },
      { store_id: "other", product_id: "tire", stock_qty: 199, active: true },
      { store_id: "mine", product_id: "tire", stock_qty: 8, active: false },
    ],
  };
  const { previewStoreCatalog } = loadTs("src/lib/preview/store-catalog.ts", {
    "@/lib/preview/fixtures": { PREVIEW_TABLES: table },
    "@/lib/store/catalog-page": catalog,
    "@/lib/store/niches": loadTs("src/lib/store/niches.ts"),
    "@/lib/ui/dates": { addDays: () => "2026-01-15" },
    "@/lib/ui/labels": { todayInBrazil: () => "2026-01-20" },
  });
  const args = { p_page: 200, p_filter: "todos", p_query: "", p_category: "", p_measure: "", p_application: "", p_sort: "nome" };
  const page = previewStoreCatalog("mine", args, true);
  assert.equal(page.filtered_count, 26);
  assert.equal(page.page, 2);
  assert.equal(page.rows.length, 2);
  assert.equal(page.totals.low, 1);
  const tire = previewStoreCatalog("mine", { ...args, p_query: "%_ QA", p_measure: "20555R16", p_application: "Passeio" }, true);
  assert.equal(tire.filtered_count, 1);
  assert.equal(tire.rows[0].stock, 2);
  assert.equal(tire.rows[0].variant_prices, true);
});
