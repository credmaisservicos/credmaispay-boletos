import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";

const root = new URL("../", import.meta.url);
const read = path => readFileSync(new URL(path, root), "utf8");

test("contract PDF records an authorized access before loading signed storage", () => {
  const route = read("src/app/api/contratos/[saleId]/route.ts");
  const migration = read("supabase/migrations/202611210222_contract_access_and_portal_serialization.sql");
  const projection = read("supabase/migrations/202611280509_audited_sale_contract_fields.sql");
  const authorizedRead = route.indexOf('await context.client.rpc("read_audited_sale_contract"');
  assert.ok(authorizedRead >= 0 && authorizedRead < route.indexOf("await loadAcceptedContractPdf"));
  assert.match(projection, /perform public\.audit_sale_contract_access\(p_sale_id\);[\s\S]*from public\.sale_contracts/);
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

test("contract download uses the sale ID for private storage only after authorization and audit", async () => {
  const sale = "a0000000-0000-4000-8000-000000000001";
  const bytes = new Uint8Array([37, 80, 68, 70]);
  const calls = [];
  let auditError = null;
  let acceptedSha = "a".repeat(64);
  const context = { membership: { active: true }, client: {
    rpc(name, args) {
      assert.equal(name, "read_audited_sale_contract");
      assert.equal(args.p_sale_id, sale);
      calls.push("audited projection");
      return { maybeSingle: async () => ({
        data: auditError ? null : { body: "Contrato de homologação", accepted_pdf_sha256: acceptedSha },
        error: auditError,
      }) };
    },
  } };
  const { GET } = loadTs("src/app/api/contratos/[saleId]/route.ts", {
    "@/lib/auth/access": { getAccessContext: async () => context },
    "@/lib/contracts/pdf": {
      async loadAcceptedContractPdfBySale(id) { assert.equal(id, sale); calls.push("private blob"); return bytes; },
      contractPdfResponse(_contract, _name, pdf) { return new Response(pdf ?? "legacy contract"); },
    },
  });
  const request = () => GET(new Request("https://test.invalid"), { params: Promise.resolve({ saleId: sale }) });

  assert.deepEqual(new Uint8Array(await (await request()).arrayBuffer()), bytes);
  assert.deepEqual(calls.splice(0), ["audited projection", "private blob"]);
  auditError = { code: "42501" };
  assert.equal((await request()).status, 404);
  assert.deepEqual(calls.splice(0), ["audited projection"]);
  auditError = null;
  acceptedSha = null;
  assert.equal(await (await request()).text(), "legacy contract");
  assert.deepEqual(calls.splice(0), ["audited projection"]);
  const invalid = await GET(new Request("https://test.invalid"), {
    params: Promise.resolve({ saleId: "-".repeat(36) }),
  });
  assert.equal(invalid.status, 404);
  assert.deepEqual(calls, []);
});
