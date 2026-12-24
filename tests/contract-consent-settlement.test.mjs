import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { readSource } from "./_source.mjs";

const migrationPath = new URL("../supabase/migrations/202611220244_contract_consent_payment_settlement.sql", import.meta.url);
const fixturePath = new URL("../tests/db/contract-consent-payment-settlement.sql", import.meta.url);

test("Asaas receipts without an accepted contract stay in reconciliation and can be reprocessed after consent", () => {
  assert.ok(existsSync(migrationPath), "contract-consent settlement migration is missing");
  assert.ok(existsSync(fixturePath), "contract-consent settlement database regression is missing");
  const migration = readSource(migrationPath);
  const fixture = readSource(fixturePath);
  const reconciliation = readSource(new URL("../src/lib/operator/reconciliation.ts", import.meta.url));

  assert.match(migration, /private\.sale_contract_payment_allowed/);
  assert.match(migration, /'contract_consent_missing'/);
  assert.match(migration, /create or replace function private\.reconciliation_items/);
  assert.match(migration, /create or replace function public\.reprocess_reconciliation_payment/);
  assert.match(fixture, /contract_consent_missing/);
  assert.match(fixture, /reprocess_reconciliation_payment/);
  assert.match(fixture, /installment_paid/);
  assert.match(reconciliation, /contract_consent_missing/);
  assert.match(reconciliation, /aceite do contrato/i);
});
