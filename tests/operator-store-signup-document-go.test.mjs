import assert from "node:assert/strict";
import test from "node:test";
import { z } from "zod";
import { loadTs } from "./_ts-module.mjs";

const id = "123e4567-e89b-12d3-a456-426614174001";
const path = "signup/123e4567-e89b-12d3-a456-426614174001.pdf";

function loadRoute({ fetch = async () => new Response(null, { status: 302, headers: { Location: "https://storage.test/private", "Cache-Control": "no-store, private", "Referrer-Policy": "no-referrer" } }), env = { GO_BACKEND_INTERNAL_URL: "http://go-backend.internal:8080" }, allowed = true } = {}) {
  return loadTs("src/app/api/operador/cadastros/[id]/cartao-cnpj/route.ts", {
    zod: { z },
    "next/server": { NextResponse: { redirect: (url, options) => Response.redirect(url, options.status) } },
    "@/lib/auth/access": { getAccessContext: async () => ({
      membership: { active: true, role: "operator", operator_role: "admin" },
      user: { id: "user-1" },
      client: {
        auth: { getSession: async () => ({ data: { session: { access_token: "verified.jwt.token" } } }) },
        rpc: async () => ({ data: path, error: null }),
      },
    }) },
    "@/lib/operator/permissions": { operatorCan: () => allowed },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => ({ storage: { from: () => ({ createSignedUrl: async () => ({ data: { signedUrl: "https://storage.test/private" }, error: null }) }) } }) },
    fetch,
  }, env);
}

test("store signup card forwards verified operator session and only privacy headers from Go", async () => {
  const calls = [];
  const { GET } = loadRoute({ fetch: async (url, init) => {
    calls.push({ url: String(url), init });
    return new Response(null, { status: 302, headers: { Location: "https://storage.test/private", "Cache-Control": "no-store, private", "Referrer-Policy": "no-referrer", "Set-Cookie": "unexpected=secret" } });
  } });
  const response = await GET(new Request(`https://admin.test/api/operador/cadastros/${id}/cartao-cnpj`), { params: Promise.resolve({ id }) });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, `http://go-backend.internal:8080/api/operador/cadastros/${id}/cartao-cnpj`);
  assert.equal(calls[0].init.headers.authorization, "Bearer verified.jwt.token");
  assert.equal(calls[0].init.cache, "no-store");
  assert.equal(calls[0].init.redirect, "manual");
  assert.equal(response.status, 302);
  assert.equal(response.headers.get("location"), "https://storage.test/private");
  assert.equal(response.headers.get("cache-control"), "no-store, private");
  assert.equal(response.headers.get("set-cookie"), null);
});

test("store signup card keeps the audited Next path when Go is not configured", async () => {
  const { GET } = loadRoute({ env: {} });
  const response = await GET(new Request(`https://admin.test/api/operador/cadastros/${id}/cartao-cnpj`), { params: Promise.resolve({ id }) });
  assert.equal(response.status, 302);
  assert.equal(response.headers.get("location"), "https://storage.test/private");
});

test("store signup card preserves the operator admin gate before calling Go", async () => {
  let called = false;
  const { GET } = loadRoute({ allowed: false, fetch: async () => { called = true; return new Response(null); } });
  const response = await GET(new Request(`https://admin.test/api/operador/cadastros/${id}/cartao-cnpj`), { params: Promise.resolve({ id }) });
  assert.equal(response.status, 403);
  assert.equal(called, false);
});
