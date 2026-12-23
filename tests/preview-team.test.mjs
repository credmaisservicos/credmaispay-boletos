import assert from "node:assert/strict";
import test from "node:test";
import * as customerEmail from "../src/lib/customer/email.ts";
import { loadTsTree } from "./_ts-module.mjs";

const fixtures = { user_memberships: [
  { user_id: "operator", role: "operator", operator_role: "admin", active: true, created_at: "2026-11-01" },
  { user_id: "analyst", role: "operator", operator_role: "analyst", active: false, created_at: "2026-11-02" },
  { user_id: "store", role: "store_admin", store_id: "store-a", active: true },
] };
const { previewRpc } = loadTsTree("src/lib/preview/rpc.ts", {
  "@/lib/customer/email": customerEmail,
  "@/lib/preview/fixtures": { PREVIEW_TABLES: fixtures },
});

test("operator team preview provides eligible fictitious owners without store members", () => {
  const result = previewRpc("operator_team", {}, null);
  assert.deepEqual(result.data.map(row => [row.user_id, row.operator_role, row.active]), [["operator", "admin", true], ["analyst", "analyst", false]]);
  assert.ok(result.data.every(row => row.email.endsWith("@exemplo.com.br") && row.last_sign_in_at === null));
});

test("store preview cannot read the operator team", () => {
  assert.equal(previewRpc("operator_team", {}, "store-a"), null);
});
