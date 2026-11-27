import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import ts from "typescript";
import * as customerEmail from "../src/lib/customer/email.ts";

const require = createRequire(import.meta.url);
const source = readFileSync(new URL("../src/lib/preview/rpc.ts", import.meta.url), "utf8");
const compiled = { exports: {} };
const fixtures = { user_memberships: [
  { user_id: "operator", role: "operator", operator_role: "admin", active: true, created_at: "2026-11-01" },
  { user_id: "analyst", role: "operator", operator_role: "analyst", active: false, created_at: "2026-11-02" },
  { user_id: "store", role: "store_admin", store_id: "store-a", active: true },
] };
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
new Function("require", "module", "exports", outputText)(name => {
  if (name === "server-only") return {};
  if (name === "@/lib/customer/email") return customerEmail;
  if (name === "@/lib/preview/fixtures") return { PREVIEW_TABLES: fixtures };
  return require(name);
}, compiled, compiled.exports);
const { previewRpc } = compiled.exports;

test("operator team preview provides eligible fictitious owners without store members", () => {
  const result = previewRpc("operator_team", {}, null);
  assert.deepEqual(result.data.map(row => [row.user_id, row.operator_role, row.active]), [["operator", "admin", true], ["analyst", "analyst", false]]);
  assert.ok(result.data.every(row => row.email.endsWith("@exemplo.com.br") && row.last_sign_in_at === null));
});

test("store preview cannot read the operator team", () => {
  assert.equal(previewRpc("operator_team", {}, "store-a"), null);
});
