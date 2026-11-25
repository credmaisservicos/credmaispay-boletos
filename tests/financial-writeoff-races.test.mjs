import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const root = new URL("../", import.meta.url);
const read = path => readFileSync(new URL(path, root), "utf8");

test("manual installment write-off cancels and closes every matching Asaas operation", () => {
  const sql = read("supabase/migrations/202611210215_entry_pix_writeoff_serialization.sql");
  assert.match(sql, /o\.remote_id is null[\s\S]*o\.target_reference='installment:'\|\|p_id::text[\s\S]*return jsonb_build_object\('busy',true\)/);
  assert.match(sql, /'asaas:'\|\|o\.environment\|\|':'\|\|o\.remote_id[\s\S]*o\.target_reference='installment:'\|\|p_id::text/);
  const payoffCharges = sql.match(/select p\.charge_id from public\.sale_payoffs p[\s\S]*?\n      union/i)?.[0] ?? "";
  assert.match(payoffCharges, /p\.status='open' and p\.charge_id like 'asaas:%'/);
  assert.doesNotMatch(payoffCharges, /charge_expires_at\s*>\s*now\(\)/);
  assert.match(sql, /set state='closed',updated_at=now\(\)[\s\S]*o\.target_reference='installment:'\|\|v_installment_id::text/);
});

test("Asaas charge claims serialize against manual write-off reservations", () => {
  const sql = read("supabase/migrations/202611210215_entry_pix_writeoff_serialization.sql");
  const claim = sql.match(/create or replace function public\.claim_asaas_operation[\s\S]*?\$\$;/i)?.[0];
  assert.ok(claim);
  assert.match(claim, /for update of s/i);
  assert.match(claim, /c\.kind='manual_writeoff'[\s\S]*raise exception 'manual payment write-off in progress'/i);
});

test("manual settlement RPCs require the finance permission in the database", () => {
  const sql = read("supabase/migrations/202611210215_entry_pix_writeoff_serialization.sql");
  const installment = sql.match(/create function public\.mark_installment_paid\([\s\S]*?\$\$;/i)?.[0];
  const entry = sql.match(/create function public\.mark_entry_paid\([\s\S]*?\$\$;/i)?.[0];
  assert.match(installment, /private\.operator_can\('finance'\)/);
  assert.match(entry, /private\.operator_can\('finance'\)/);
  assert.doesNotMatch(installment, /private\.is_operator\(\)/);
  assert.doesNotMatch(entry, /private\.is_operator\(\)/);
});
