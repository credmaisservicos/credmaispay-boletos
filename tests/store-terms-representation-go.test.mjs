import test from "node:test";
import assert from "node:assert/strict";
import { loadTs } from "./_ts-module.mjs";

const id = "a0000000-0000-4000-8000-000000000001";
const token = "operator-jwt";

function setup({ goBackendURL, isAdmin = true, fetchImpl = async () => { throw new Error("unexpected Go request"); } } = {}) {
  const calls = [];
  const context = {
    membership: { active: true, role: "operator", operator_role: isAdmin ? "admin" : "finance" },
    client: {
      auth: { getSession: async () => ({ data: { session: { access_token: token } } }) },
      rpc: async (name, args) => { calls.push({ rpc: name, args }); return { data: "stores/store/proof.pdf", error: null }; },
    },
  };
  const admin = { storage: { from: (bucket) => ({ createSignedUrl: async (path, ttl, options) => {
    calls.push({ bucket, path, ttl, options });
    return { data: { signedUrl: "https://storage.invalid/signed/proof.pdf?token=opaque" }, error: null };
  } }) } };
  const { GET } = loadTs("src/app/api/operador/lojas/poderes/[id]/route.ts", {
    "next/server": { NextResponse: { redirect: (url, init) => new Response(null, { status: init.status, headers: { ...init.headers, Location: String(url) } }) } },
    zod: { z: { uuid: () => ({ safeParse: (value) => ({ success: /^[0-9a-f-]{36}$/i.test(value), data: value }) }) } },
    "@/lib/auth/access": { getAccessContext: async () => context },
    "@/lib/operator/permissions": { operatorCan: (_role, capability) => capability === "admin" && isAdmin },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => admin },
    fetch: fetchImpl,
  }, { GO_BACKEND_INTERNAL_URL: goBackendURL });
  return { GET: (request = new Request(`https://app.invalid/api/operador/lojas/poderes/${id}`)) => GET(request, { params: Promise.resolve({ id }) }), calls };
}

test("store powers document forwards the verified admin session to Go", async () => {
  const requests = [];
  const s = setup({ goBackendURL: "http://go.internal:8080", fetchImpl: async (url, options) => {
    requests.push({ url: String(url), options });
    return new Response(null, { status: 302, headers: { Location: "https://storage.invalid/signed/proof.pdf?token=opaque", "Cache-Control": "no-store, private", "Referrer-Policy": "no-referrer" } });
  } });
  const response = await s.GET();
  assert.equal(response.status, 302);
  assert.equal(response.headers.get("location"), "https://storage.invalid/signed/proof.pdf?token=opaque");
  assert.equal(response.headers.get("cache-control"), "no-store, private");
  assert.match(requests[0].url, new RegExp(`/api/operador/lojas/poderes/${id}$`));
  assert.equal(requests[0].options.headers.authorization, `Bearer ${token}`);
  assert.equal(s.calls.length, 0);
});

test("store powers document keeps audited Next fallback when Go is not configured", async () => {
  const s = setup();
  const response = await s.GET();
  assert.equal(response.status, 302);
  assert.equal(response.headers.get("location"), "https://storage.invalid/signed/proof.pdf?token=opaque");
  assert.deepEqual(s.calls, [{ rpc: "access_store_terms_representation", args: { p_id: id } }, {
    bucket: "store-terms-representation", path: "stores/store/proof.pdf", ttl: 60, options: { download: true },
  }]);
});

test("a non-admin is rejected before forwarding the store powers document", async () => {
  let requests = 0;
  const s = setup({ goBackendURL: "http://go.internal:8080", isAdmin: false, fetchImpl: async () => { requests++; return new Response(null, { status: 302 }); } });
  const response = await s.GET();
  assert.equal(response.status, 404);
  assert.equal(requests, 0);
  assert.equal(s.calls.length, 0);
});
