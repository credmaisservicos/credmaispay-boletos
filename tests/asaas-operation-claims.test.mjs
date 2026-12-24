import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { readSource } from "./_source.mjs";

const migrationDir = new URL("../supabase/migrations/", import.meta.url);
const migrationNames = readdirSync(migrationDir).filter(name => /^202611\d+_.*\.sql$/.test(name)).sort();
const latestClaimMigration = migrationNames.reverse().find(name => {
  if (name <= "202611210225_customer_payment_proof_cancellation.sql") return false;
  return readSource(new URL(name, migrationDir)).includes("create or replace function public.claim_asaas_operation(");
});

test("a corrected request after definite Asaas rejection receives a new operation generation", () => {
  assert.ok(latestClaimMigration, "a forward migration must update the operation claim without editing history");
  const source = readSource(new URL(latestClaimMigration, migrationDir));
  const claim = source.match(/create or replace function public\.claim_asaas_operation\([\s\S]*?\$\$;/i)?.[0] ?? "";
  assert.match(claim, /state\s*=\s*'rejected'[\s\S]*?for update/i);
  assert.match(claim, /remote_id\s+is\s+null/i, "only a definite rejection without a remote payment may be replaced");
  assert.match(claim, /if\s+v_rejected\.request_hash\s*=\s*p_hash\s+then[\s\S]*?end if;[\s\S]*?v_key\s*:=\s*v_key\s*\|\|/i, "same payload reuses the rejected claim; a corrected payload creates a distinct generation");
  assert.match(claim, /v_key\s*:=\s*v_key\s*\|\|/i);
  assert.match(claim, /v_external\s*:=\s*v_external\s*\|\|/i);
  assert.match(source, /revoke all on function public\.claim_asaas_operation/i);
  assert.match(source, /grant execute on function public\.claim_asaas_operation[^;]*to service_role/i);
});
