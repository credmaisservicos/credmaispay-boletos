import test from "node:test";
import assert from "node:assert/strict";
import { loadTs } from "./_ts-module.mjs";

const id = "20000000-0000-4000-9000-000000000001";
const token = "operator-or-store-jwt";

function setup({ goBackendURL, role = "operator", operatorRole = "analyst", storeId = null, fetchImpl = async () => { throw new Error("unexpected Go request"); } } = {}) {
  const calls = [];
  const client = {
    auth: { getSession: async () => ({ data: { session: { access_token: token } } }) },
    from: table => {
      calls.push(table);
      const query = { select: () => query, eq: () => query, maybeSingle: async () => ({ data: {
        id, object_path: "synthetic/credit.pdf", document_type: "bank_statement", storage_removed_at: null,
      }, error: null }) };
      return query;
    },
    rpc: async (name, args) => { calls.push([name, args]); return { data: null, error: null }; },
  };
  const { GET } = loadTs("src/app/api/documentos/[id]/route.ts", {
    "next/server": { NextResponse: { redirect: (url, options) => new Response(null, { status: options.status, headers: { ...options.headers, Location: String(url) } }) } },
    "@/lib/auth/access": { getAccessContext: async () => ({ membership: { active: true, role, operator_role: operatorRole, store_id: storeId }, client }) },
    "@/lib/operator/permissions": loadTs("src/lib/operator/permissions.ts"),
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => ({ storage: { from: bucket => ({ createSignedUrl: async (path, ttl) => {
      calls.push([bucket, path, ttl]);
      return { data: { signedUrl: "https://storage.invalid/signed/credit.pdf?token=opaque" }, error: null };
    } }) } }) },
    fetch: fetchImpl,
  }, { GO_BACKEND_INTERNAL_URL: goBackendURL });
  return { calls, GET: request => GET(request, { params: Promise.resolve({ id }) }) };
}

test("credit document forwards JWT and the server-selected unit to Go", async () => {
  const requests = [];
  const s = setup({ goBackendURL: "http://go.internal:8080", role: "store_staff", storeId: "223e4567-e89b-12d3-a456-426614174000", fetchImpl: async (url, options) => {
    requests.push({ url: String(url), options });
    return new Response(null, { status: 302, headers: { Location: "https://storage.invalid/signed/credit.pdf?token=opaque", "Cache-Control": "no-store, private", "Referrer-Policy": "no-referrer" } });
  } });
  const response = await s.GET(new Request(`https://app.invalid/api/documentos/${id}`, { headers: { "x-active-store": "attacker-selected-unit" } }));
  assert.equal(response.status, 302);
  assert.equal(response.headers.get("location"), "https://storage.invalid/signed/credit.pdf?token=opaque");
  assert.equal(response.headers.get("cache-control"), "no-store, private");
  assert.equal(requests[0].url, `http://go.internal:8080/api/documentos/${id}`);
  assert.equal(requests[0].options.headers.authorization, `Bearer ${token}`);
  assert.equal(requests[0].options.headers["x-active-store"], "223e4567-e89b-12d3-a456-426614174000");
  assert.deepEqual(s.calls, []);
});

test("operator credit gate runs before the Go proxy", async () => {
  let requests = 0;
  const s = setup({ goBackendURL: "http://go.internal:8080", operatorRole: "finance", fetchImpl: async () => { requests++; return new Response(null, { status: 302 }); } });
  const response = await s.GET(new Request(`https://app.invalid/api/documentos/${id}`));
  assert.equal(response.status, 403);
  assert.equal(requests, 0);
  assert.deepEqual(s.calls, []);
});

test("document route preserves the existing RLS lookup, audit and Storage fallback", async () => {
  const s = setup();
  const response = await s.GET(new Request(`https://app.invalid/api/documentos/${id}`));
  assert.equal(response.status, 302);
  assert.equal(response.headers.get("cache-control"), "no-store, private");
  assert.deepEqual(s.calls, ["application_documents", ["audit_document_access", { p_document_id: id }], ["application-documents", "synthetic/credit.pdf", 60]]);
});
