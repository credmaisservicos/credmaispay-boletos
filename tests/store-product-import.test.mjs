import assert from "node:assert/strict";
import test from "node:test";
import { parseProductImportRows, PRODUCT_IMPORT_MAX_BYTES, PRODUCT_IMPORT_MAX_ROWS } from "../src/lib/store/product-import.ts";

test("product JSON accepts the database field format and preserves the barcode exactly", () => {
  assert.deepEqual(parseProductImportRows('[{"name":"Produto exemplo","sku":"EX-01","barcode":"0001234","price_cents":12990}]'), [
    { name: "Produto exemplo", sku: "EX-01", barcode: "0001234", price_cents: 12990 },
  ]);
  assert.deepEqual(parseProductImportRows(JSON.stringify(Array.from({ length: PRODUCT_IMPORT_MAX_ROWS }, () => ({})))).length, 500);
});

test("product JSON rejects unexpected top-level types, empty and over-limit batches", () => {
  for (const value of [null, "", "[", "{}", "true", "[]", "[1]", "[null]", "[[]]", '[{"price_cents":1e400}]', JSON.stringify(Array(PRODUCT_IMPORT_MAX_ROWS + 1).fill({}))]) {
    assert.equal(parseProductImportRows(value), null, String(value).slice(0, 40));
  }
  assert.equal(parseProductImportRows(JSON.stringify([{ description: "é".repeat(PRODUCT_IMPORT_MAX_BYTES / 2) }])), null);
});
