import assert from "node:assert/strict";
import test from "node:test";
import { readSource } from "./_source.mjs";
import { loadTs } from "./_ts-module.mjs";

const root = new URL("../", import.meta.url);
const read = path => readSource(new URL(path, root));
const id = "123e4567-e89b-12d3-a456-426614174000";
const signed = "https://supabase.example.test/storage/v1/object/sign/customer-attachments/requests/file.pdf?token=short";

test("Go keeps customer attachment authorization and audited retention RPC before signing", () => {
  const go = read("backend/internal/customerattachments/route.go");
  const migration = read("supabase/migrations/202611060127_document_retention.sql");
  const handler = go.slice(go.indexOf("func (h *Handler) Get"), go.indexOf("type RESTAccess"));
  assert.ok(handler.indexOf("h.access.Authorize") < handler.indexOf("CreateSignedURL"));
  assert.match(handler, /retentionRemoved/);
  assert.match(migration, /customer_attachment_access\(p_token text,p_id uuid\)/);
  assert.match(migration, /customer_attachment\.customer_accessed/);
  assert.match(migration, /grant execute on function public\.customer_attachment_access\(text,uuid\) to service_role/i);
});

test("customer attachment proxy forwards only the signed Supabase redirect", async () => {
  const calls = [];
  const { GET } = loadTs("src/app/api/cliente/anexo/[id]/route.ts", {
    "@/lib/customer/session": { customerToken: async () => "A".repeat(43) },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => { throw new Error("Next fallback must not run") } },
    "next/server": { NextResponse: { redirect: (url, options) => new Response(null, { status: typeof options === "number" ? options : options.status, headers: { location: url, ...(typeof options === "object" ? options.headers : {}) } }) } },
    fetch: async (url, init) => {
      calls.push({ url: String(url), init });
      return new Response(null, { status: 302, headers: { location: signed, "cache-control": "no-store, private", "referrer-policy": "no-referrer", "x-robots-tag": "noindex", "x-go-attachment-audited": "1" } });
    },
  }, { GO_BACKEND_INTERNAL_URL: "http://go-backend.internal:8080", NEXT_PUBLIC_SUPABASE_URL: "https://supabase.example.test" });
  const response = await GET(new Request(`https://example.test/api/cliente/anexo/${id}`), { params: Promise.resolve({ id }) });
  assert.equal(calls.length, 1);
  assert.equal(new URL(calls[0].url).pathname, `/api/cliente/anexo/${id}`);
  assert.equal(calls[0].init.headers.authorization, `Bearer ${"A".repeat(43)}`);
  assert.equal(calls[0].init.redirect, "manual");
  assert.equal(response.status, 302);
  assert.equal(response.headers.get("location"), signed);
  assert.equal(response.headers.get("x-go-attachment-audited"), null);
  assert.equal(response.headers.get("referrer-policy"), "no-referrer");
});

test("customer attachment falls back before access, but does not repeat an audited access", async () => {
  let adminCalls = 0;
  const admin = {
    rpc: async () => { adminCalls++; return { data: "requests/file.pdf", error: null }; },
    storage: { from: bucket => ({ createSignedUrl: async (path, lifetime) => {
      assert.equal(bucket, "customer-attachments"); assert.equal(path, "requests/file.pdf"); assert.equal(lifetime, 60);
      return { data: { signedUrl: signed }, error: null };
    } }) },
  };
  const overrides = {
    "@/lib/customer/session": { customerToken: async () => "A".repeat(43) },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => admin },
    "next/server": { NextResponse: { redirect: (url, options) => new Response(null, { status: typeof options === "number" ? options : options.status, headers: { location: url, ...(typeof options === "object" ? options.headers : {}) } }) } },
    fetch: async () => new Response("unavailable", { status: 503 }),
  };
  const options = { GO_BACKEND_INTERNAL_URL: "http://go-backend.internal:8080", NEXT_PUBLIC_SUPABASE_URL: "https://supabase.example.test" };
  const fallback = loadTs("src/app/api/cliente/anexo/[id]/route.ts", overrides, options);
  assert.equal((await fallback.GET(new Request(`https://example.test/api/cliente/anexo/${id}`), { params: Promise.resolve({ id }) })).status, 302);
  assert.equal(adminCalls, 1);

  adminCalls = 0;
  const audited = loadTs("src/app/api/cliente/anexo/[id]/route.ts", {
    ...overrides,
    fetch: async () => new Response("signing unavailable", { status: 503, headers: { "content-type": "text/plain; charset=utf-8", "x-go-attachment-audited": "1", "cache-control": "no-store, private", "referrer-policy": "no-referrer", "x-robots-tag": "noindex" } }),
  }, options);
  const response = await audited.GET(new Request(`https://example.test/api/cliente/anexo/${id}`), { params: Promise.resolve({ id }) });
  assert.equal(response.status, 503);
  assert.equal(adminCalls, 0);
});
