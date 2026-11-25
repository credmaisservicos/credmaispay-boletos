import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const root = new URL("../", import.meta.url);
const read = path => readFileSync(new URL(path, root), "utf8");

test("customer contract PDFs are audited after token authorization and before storage access", () => {
  const customer = read("src/app/api/cliente/contrato/[saleId]/route.ts");
  const portal = read("src/app/c/[token]/contrato/route.ts");
  const migration = read("supabase/migrations/202611220245_customer_contract_pdf_access_audit.sql");

  for (const [route, source] of [["customer session", customer], ["portal token", portal]]) {
    assert.ok(source.indexOf("audit_customer_contract_access") > source.indexOf("if (!contract)"), `${route} audit must follow authorization`);
    assert.ok(source.indexOf("audit_customer_contract_access") < source.indexOf("await loadAcceptedContractPdf"), `${route} audit must precede PDF access`);
    assert.match(source, /audit_customer_contract_access/);
  }
  assert.match(migration, /auth\.role\(\).*service_role/i);
  assert.match(migration, /private\.customer_session_cpf\(p_token\)/);
  assert.match(migration, /customer_portal_links/);
  assert.match(migration, /contract\.accessed/);
});
