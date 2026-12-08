import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("an item at one cent never goes on sale by accident", () => {
  const read = (path) => readFileSync(new URL(`../src/app/${path}`, import.meta.url), "utf8");
  assert.match(read("actions/products.ts"), /\.eq\("category", "Falta preço"\)\.gt\("price_cents", 1\)/);
  assert.match(read("actions/store-tools.ts"), /\.gt\("price_cents", active \? 1 : 0\)/);
  assert.match(read("loja/produtos/precos/page.tsx"), /\.gt\("price_cents", 1\)/);
});
