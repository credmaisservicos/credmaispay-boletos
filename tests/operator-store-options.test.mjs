import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

function loadStoreOptions() {
  const source = readFileSync(new URL("../src/lib/queries/operator-stores.ts", import.meta.url), "utf8");
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const module = { exports: {} };
  new Function("require", "module", "exports", js)(() => ({}), module, module.exports);
  return module.exports.loadOperatorStoreOptions;
}

function storeClient(stores, failAfterPage = false) {
  return {
    from(table) {
      assert.equal(table, "stores");
      let rows = stores;
      const query = {
        select() { return query; },
        eq(field, value) { rows = rows.filter(row => row[field] === value); return query; },
        not(field, operator, value) {
          assert.equal(operator, "like");
          rows = rows.filter(row => !row[field].startsWith(value.slice(0, -1)));
          return query;
        },
        order(field) { assert.equal(field, "id"); return query; },
        gt(field, value) {
          assert.equal(field, "id");
          rows = failAfterPage ? null : rows.filter(row => row.id > value);
          return query;
        },
        limit(limit) { return Promise.resolve(rows ? { data: rows.slice(0, limit), error: null } : { data: null, error: { message: "offline" } }); },
      };
      return query;
    },
  };
}

const stores = Array.from({ length: 1003 }, (_, index) => ({
  id: String(index).padStart(4, "0"),
  name: index === 1001 ? "Ágata" : "Mesma loja",
  active: index !== 1000,
  slug: index === 1002 ? "loja-teste-qa-interna" : "comercial",
}));

test("loads all operator store options through the API ceiling and keeps scope and display ordering", async () => {
  const load = loadStoreOptions();
  const { data, error } = await load(storeClient(stores), "materials");
  assert.equal(error, null);
  assert.equal(data.length, 1001);
  assert.equal(data[0].id, "1001");
  assert.equal(data.at(-1).id, "0999");
});

test("does not publish a partial store list when a later request fails", async () => {
  const { data, error } = await loadStoreOptions()(storeClient(stores, true));
  assert.equal(data, null);
  assert.equal(error.message, "offline");
});
