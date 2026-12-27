import assert from "node:assert/strict";
import test from "node:test";
import { readSource } from "./_source.mjs";
import { loadTs } from "./_ts-module.mjs";

const root = new URL("../", import.meta.url);
const read = path => readSource(new URL(path, root));

test("customer contract PDFs are audited after token authorization and before storage access", () => {
  const customer = read("src/app/api/cliente/contrato/[saleId]/route.ts");
  const portal = read("src/app/c/[token]/contrato/route.ts");
  const go = read("backend/internal/customercontracts/contracts.go");
  const migration = read("supabase/migrations/202611220245_customer_contract_pdf_access_audit.sql");

  for (const [route, source] of [["customer session", customer], ["portal token", portal]]) {
    assert.ok(source.indexOf("audit_customer_contract_access") > source.indexOf("if (!contract)"), `${route} audit must follow authorization`);
    assert.ok(source.indexOf("audit_customer_contract_access") < source.indexOf("await loadAcceptedContractPdf"), `${route} audit must precede PDF access`);
    assert.match(source, /audit_customer_contract_access/);
  }
  const handler = go.slice(go.indexOf("func (h *Handler) Get"));
  assert.ok(handler.indexOf("h.store.Get") < handler.indexOf("h.auditor.Audit"), "Go must authorize the customer contract before auditing");
  assert.ok(handler.indexOf("h.auditor.Audit") < handler.indexOf("DownloadSaleContract"), "Go must audit before reading private storage");
  assert.match(migration, /auth\.role\(\).*service_role/i);
  assert.match(migration, /private\.customer_session_cpf\(p_token\)/);
  assert.match(migration, /customer_portal_links/);
  assert.match(migration, /contract\.accessed/);
});

test("customer contract proxy forwards a valid Go PDF and retains Next fallback", async () => {
  const saleId = "11111111-1111-4111-8111-111111111111";
  const calls = [];
  const { GET } = loadTs("src/app/api/cliente/contrato/[saleId]/route.ts", {
    "@/lib/contracts/pdf": {
      loadAcceptedContractPdf: async () => undefined,
      contractPdfResponse: () => new Response("next fallback PDF", { headers: { "content-type": "application/pdf" } }),
    },
    "@/lib/customer/session": { customerToken: async () => "A".repeat(43), customerRpc: async () => ({ body: "contract", sha256: "a".repeat(64), version: 1, status: "pending", accepted_at: null, accepted_name: null, accepted_pdf_sha256: null, accepted_pdf_path: null }) },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => ({ rpc: async () => ({ error: null }) }) },
    fetch: async (url, init) => {
      calls.push({ url: String(url), init });
      return new Response("%PDF-1.4\n%%EOF", { headers: { "content-type": "application/pdf", "content-disposition": 'attachment; filename="contrato-credmaispay.pdf"', "cache-control": "private, no-store", "x-contract-pdf-sha256": "c".repeat(64) } });
    },
  }, { GO_BACKEND_INTERNAL_URL: "http://go-backend.internal:8080" });

  const response = await GET(new Request(`https://example.test/api/cliente/contrato/${saleId}`), { params: Promise.resolve({ saleId }) });
  assert.equal(calls.length, 1);
  assert.equal(new URL(calls[0].url).pathname, `/api/cliente/contrato/${saleId}`);
  assert.equal(calls[0].init.headers.authorization, `Bearer ${"A".repeat(43)}`);
  assert.equal(calls[0].init.cache, "no-store");
  assert.equal(response.headers.get("x-contract-pdf-sha256"), "c".repeat(64));
  assert.equal(response.headers.get("cache-control"), "private, no-store");

  const fallback = loadTs("src/app/api/cliente/contrato/[saleId]/route.ts", {
    "@/lib/contracts/pdf": {
      loadAcceptedContractPdf: async () => undefined,
      contractPdfResponse: () => new Response("next fallback PDF", { headers: { "content-type": "application/pdf" } }),
    },
    "@/lib/customer/session": { customerToken: async () => "A".repeat(43), customerRpc: async () => ({ body: "contract", sha256: "a".repeat(64), version: 1, status: "pending", accepted_at: null, accepted_name: null, accepted_pdf_sha256: null, accepted_pdf_path: null }) },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => ({ rpc: async () => ({ error: null }) }) },
    fetch: async () => new Response("unavailable", { status: 503 }),
  }, { GO_BACKEND_INTERNAL_URL: "http://go-backend.internal:8080" });
  assert.equal((await fallback.GET(new Request(`https://example.test/api/cliente/contrato/${saleId}`), { params: Promise.resolve({ saleId }) })).status, 200);
});
