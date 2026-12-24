import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readSource } from "./_source.mjs";

const migration = readFileSync(new URL("../supabase/migrations/202611220250_pix_automatic_authorization_claims.sql", import.meta.url), "utf8");
const source = readSource(new URL("../src/lib/bank/pix-automatic.ts", import.meta.url));

test("the database keeps ambiguous Pix Automatic authorization claims attached to a sale", () => {
  assert.match(migration, /kind in \('charge','transfer','authorization'\)/);
  assert.match(migration, /kind='authorization'[\s\S]*?state in \('creating','created','uncertain'\)/);
  assert.match(migration, /jsonb_build_object\('authorization_pending',true/);
  assert.match(migration, /close_pix_auto_operation_for_terminal_authorization/);
});

test("Pix Automatic persists its provider claim before POST and surfaces uncertain outcomes", () => {
  assert.match(source, /p_kind: "authorization"/);
  assert.ok(source.indexOf('admin.rpc("claim_asaas_operation"') < source.indexOf('asaasRequest(config, "/pix/automatic/authorizations", "POST"'));
  assert.match(source, /state: ambiguous \? "uncertain" : "rejected"/);
  assert.match(source, /reservation\?\.authorization_pending \|\| reservation\?\.charge_pending\) return "uncertain"/);
});
