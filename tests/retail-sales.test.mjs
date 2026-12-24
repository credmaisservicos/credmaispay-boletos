import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as retailSales from "../src/lib/store/retail-sales.mjs";
import { readSource } from "./_source.mjs";
const { parseRetailSaleItems } = retailSales;

assert.deepEqual(parseRetailSaleItems(JSON.stringify([
    { product_id: "11111111-1111-4111-8111-111111111111", variant_id: null, quantity: 2 },
    { product_id: "22222222-2222-4222-8222-222222222222", variant_id: "33333333-3333-4333-8333-333333333333", quantity: 1 },
  ])), [
    { productId: "11111111-1111-4111-8111-111111111111", variantId: null, quantity: 2 },
    { productId: "22222222-2222-4222-8222-222222222222", variantId: "33333333-3333-4333-8333-333333333333", quantity: 1 },
  ]);

const productId = "11111111-1111-4111-8111-111111111111";
const variantId = "33333333-3333-4333-8333-333333333333";
assert.equal(typeof retailSales.mergeRetailSaleRows, "function", "manually repeated products must be combined before submission");
if (typeof retailSales.mergeRetailSaleRows === "function") {
  assert.deepEqual(retailSales.mergeRetailSaleRows([
    { productId, variantId: "", quantity: "2" },
    { productId, variantId: null, quantity: "3" },
    { productId, variantId, quantity: "1" },
    { productId, variantId, quantity: "4" },
  ]), [
    { productId, variantId: null, quantity: 5 },
    { productId, variantId, quantity: 5 },
  ], "same product and variant merge while distinct variants stay separate");
}

const saleFormSource = readSource(new URL("../src/components/store/retail-sale-form.tsx", import.meta.url));
const aftersaleFormSource = readSource(new URL("../src/components/store/retail-aftersale-forms.tsx", import.meta.url));
assert.match(saleFormSource, /mergeRetailSaleRows\(rows\)/, "the hidden sale payload must use merged manual rows");
assert.match(saleFormSource, /ref=\{catalogSearchRef\}/, "catalog search should keep a ref for keyboard focus recovery");
assert.match(saleFormSource, /catalogSearchRef\.current\?\.focus\(\)/, "selecting a catalog result must return focus to search");
for (const field of ["paymentMethod", "customerName", "customerPhone"]) {
  assert.match(saleFormSource, new RegExp(`value=\\{${field}\\}`), `${field} must stay controlled after a failed submission`);
}
for (const field of ["kind", "summary", "notes"]) {
  assert.match(aftersaleFormSource, new RegExp(`value=\\{${field}\\}`), `${field} must stay controlled after a failed submission`);
}
assert.match(aftersaleFormSource, /value=\{nextStatus\}/, "status must stay controlled after a failed submission");

assert.equal(parseRetailSaleItems("not-json"), null);
assert.equal(parseRetailSaleItems("{}"), null);
assert.equal(parseRetailSaleItems(JSON.stringify([{ product_id: productId, quantity: 0 }])), null);
assert.equal(parseRetailSaleItems(JSON.stringify([{ product_id: "invalid", quantity: 1 }])), null);
assert.equal(parseRetailSaleItems(JSON.stringify([
  { product_id: productId, quantity: 1 }, { product_id: productId, quantity: 1 },
])), null);
assert.equal(parseRetailSaleItems(JSON.stringify(Array.from({ length: 31 }, (_, i) => ({
    product_id: `11111111-1111-4111-8111-${String(i).padStart(12, "0")}`, quantity: 1,
  })))), null);
console.log("retail sale item assertions passed");

const catalog = [
  { id: "phone-1", name: "Celular Árvore", sku: "MODELO-A", barcode: "789-123", variants: [
    { id: "variant-1", sku: "IMEI-ABC", attributes: { armazenamento: "128 GB" } },
  ] },
  { id: "phone-2", name: "Celular Arco", sku: null, barcode: "789-123", variants: [] },
];
assert.equal(typeof retailSales.findRetailCatalogMatches, "function", "checkout must support catalog search and scanner codes");
if (typeof retailSales.findRetailCatalogMatches === "function") {
  assert.deepEqual(retailSales.findRetailCatalogMatches(catalog, " imei-abc "), [
    { productId: "phone-1", variantId: "variant-1", exactCode: true },
  ]);
  assert.deepEqual(retailSales.findRetailCatalogMatches(catalog, "arvore"), [
    { productId: "phone-1", variantId: null, exactCode: false },
  ]);
  assert.deepEqual(retailSales.findRetailCatalogMatches(catalog, "789123"), [
    { productId: "phone-1", variantId: null, exactCode: true },
    { productId: "phone-2", variantId: null, exactCode: true },
  ], "duplicate barcodes must remain ambiguous instead of choosing the wrong product");
}

assert.equal(typeof retailSales.retailReceiptMatchesTotal, "function", "receipt must be withheld when line items do not match the recorded total");
if (typeof retailSales.retailReceiptMatchesTotal === "function") {
  const lines = [
    { quantity: 2, unit_price_cents: "12500", total_cents: "25000" },
    { quantity: 1, unit_price_cents: 7500, total_cents: 7500 },
  ];
  assert.equal(retailSales.retailReceiptMatchesTotal("32500", lines), true);
  assert.equal(retailSales.retailReceiptMatchesTotal("30000", lines), false);
  assert.equal(retailSales.retailReceiptMatchesTotal("32500", []), false);
  assert.equal(retailSales.retailReceiptMatchesTotal("32500", [{ quantity: 2, unit_price_cents: 12500, total_cents: 20000 }]), false);
}

assert.equal(typeof retailSales.normalizeRetailSalesFilters, "function", "sales list and CSV must share bounded filters");
if (typeof retailSales.normalizeRetailSalesFilters === "function") {
  assert.deepEqual(retailSales.normalizeRetailSalesFilters({ q: "  (11) 99900-1122  ", metodo: "pix", de: "2026-11-01", ate: "2026-11-20" }), {
    q: "(11) 99900-1122", phone: "11999001122", method: "pix", from: "2026-11-01", until: "2026-11-20", invalidRange: false,
  });
  assert.deepEqual(retailSales.normalizeRetailSalesFilters({ q: "  Ana  %_", metodo: "wire", de: "2026-02-30", ate: "2026-11-01" }), {
    q: "Ana", phone: "", method: "", from: "", until: "2026-11-01", invalidRange: true,
  });
  assert.equal(retailSales.normalizeRetailSalesFilters({ de: "2026-11-20", ate: "2026-11-01" }).invalidRange, true);
  assert.equal(retailSales.normalizeRetailSalesFilters({ q: ["Ana", "Eva"], metodo: ["pix", "cash"] }).q, "Ana");
}

const retailMigration = readFileSync(new URL("../supabase/migrations/202611170210_retail_sales_aftersale.sql", import.meta.url), "utf8");
const retailDbTest = readFileSync(new URL("./db/retail-sales-aftersale.sql", import.meta.url), "utf8");
assert.match(retailMigration, /add column retail_sale_id uuid;\s*alter table public\.stock_movements add constraint stock_movements_retail_sale_fk\s+foreign key \(retail_sale_id,store_id\) references public\.store_retail_sales\(id,store_id\)/i);
assert.match(retailDbTest, /insert into public\.stock_movements[\s\S]*exception when foreign_key_violation/i);
