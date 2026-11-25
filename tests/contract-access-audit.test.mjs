import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const root = new URL("../", import.meta.url);
const read = path => readFileSync(new URL(path, root), "utf8");

test("contract PDF records an authorized access before loading signed storage", () => {
  const route = read("src/app/api/contratos/[saleId]/route.ts");
  const migration = read("supabase/migrations/202611210222_contract_access_and_portal_serialization.sql");
  assert.ok(route.indexOf('await context.client.rpc("audit_sale_contract_access"') < route.indexOf("await loadAcceptedContractPdf"));
  assert.match(migration, /create function public\.audit_sale_contract_access\(p_sale_id uuid\)/i);
  assert.match(migration, /private\.can_see_sale\(p_sale_id\)/);
  assert.match(migration, /contract\.accessed/);
});

test("concurrent portal-link creation cannot revoke the token just returned by another request", () => {
  const migration = read("supabase/migrations/202611210222_contract_access_and_portal_serialization.sql");
  const create = migration.match(/create or replace function public\.create_portal_link[\s\S]*?\$\$;/i)?.[0];
  assert.ok(create);
  assert.match(create, /for update/i);
  assert.match(create, /created_at\s*>\s*now\(\)\s*-\s*interval\s+'1 minute'/i);
  assert.match(create, /portal_link_recently_created/);
});

test("contract reads and customer portal links require selling permission for store staff", () => {
  const migration = read("supabase/migrations/202611230257_contract_selling_capability.sql");
  const policy = migration.match(/create policy sale_contracts_read[\s\S]*?;/i)?.[0];
  const audit = migration.match(/create or replace function public\.audit_sale_contract_access[\s\S]*?\$\$;/i)?.[0];
  const create = migration.match(/create or replace function public\.create_portal_link[\s\S]*?\$\$;/i)?.[0];
  assert.ok(policy);
  assert.ok(audit);
  assert.ok(create);
  assert.match(policy, /private\.store_can\('vender'\)/i);
  assert.match(audit, /private\.store_can\('vender'\)/i);
  assert.match(create, /private\.store_can\('vender'\)/i);
  assert.match(policy, /private\.is_operator\(\)/i, "operator contract access must remain available");
  assert.match(audit, /private\.is_operator\(\)/i, "operator contract audit must remain available");
  assert.match(create, /private\.is_operator\(\)/i, "operator portal links must remain available");
});
