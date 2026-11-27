import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const source = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");

test("fichas online list bulk actions only for visible unconverted rows", () => {
  const page = source("app/loja/fichas/page.tsx");
  assert.match(page, /canComplement\s*\|\|\s*assignmentOptions\.length > 0/);
  assert.match(page, /!converted && \["new", "opened"\]\.includes\(row\.status\)/);
  assert.match(page, /form="fichas-bulk" name="ids" value=\{row\.id\}/);
  const form = source("app/loja/fichas/bulk-fichas.tsx");
  assert.match(form, /id="fichas-bulk" action=\{bulkStorePreApplications\}/);
  assert.match(form, /name="confirm" value="yes" required/);
});

test("server action validates the batch and calls the database only once", () => {
  const action = source("app/actions/store-tools.ts").split("export async function bulkStorePreApplications")[1]?.split("// ----")[0] ?? "";
  assert.match(action, /z\.array\(z\.uuid\(\)\)\.min\(1\)\.max\(50\)/);
  assert.match(action, /storeCan.*"propostas_atribuir"/);
  assert.match(action, /storeCan.*"propostas_complementar"/);
  assert.equal(Array.from(action.matchAll(/client\.rpc\("bulk_store_pre_applications"/g)).length, 1);
  assert.match(action, /fichasListQuery\(formData\.get\("voltarFichas"\), sealQuery\)/);
});
