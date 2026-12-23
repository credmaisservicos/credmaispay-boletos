import assert from "node:assert/strict";
import test from "node:test";
import { readSource } from "./_source.mjs";

test("an item at one cent never goes on sale by accident", () => {
  const read = (path) => readSource(new URL(`../src/app/${path}`, import.meta.url));
  assert.match(read("actions/products.ts"), /\.eq\("category", "Falta preço"\)\.gt\("price_cents", 1\)/);
  assert.match(read("actions/store-tools.ts"), /\.gt\("price_cents", active \? 1 : 0\)/);
  assert.match(read("loja/produtos/precos/page.tsx"), /\.gt\("price_cents", 1\)/);
});
