import test from "node:test";
import assert from "node:assert/strict";
import { loadTs } from "./_ts-module.mjs";

const id = "a0000000-0000-4000-8000-000000000001";
const artifact = "document-back";
const token = "operator-jwt";

function setup({ goBackendURL, canReview = true, fetchImpl = async () => { throw new Error("unexpected Go request"); } } = {}) {
  const calls = [];
  const access = {
    membership: { active: true, role: "operator", operator_role: canReview ? "credit" : "finance" },
    client: {
      auth: { getSession: async () => ({ data: { session: { access_token: token } } }) },
      rpc: async (name, args) => { calls.push({ rpc: name, args }); return { data: `${id}/${artifact}`, error: null }; },
    },
  };
  const admin = { storage: { from: (bucket) => ({ createSignedUrl: async (path, ttl, options) => {
    calls.push({ bucket, path, ttl, options });
    return { data: { signedUrl: "https://storage.invalid/signed/document.jpg?download=&token=opaque" }, error: null };
  } }) } };
  const { GET } = loadTs("src/app/api/operador/identidade/[id]/[artifact]/route.ts", {
    "next/server": { NextResponse: { redirect: (url, init) => new Response(null, { status: init.status, headers: { ...init.headers, Location: String(url) } }) } },
    "@/lib/auth/access": { getAccessContext: async () => access },
    "@/lib/identity/contract-capture": { CONTRACT_IDENTITY_BUCKET: "contract-identity", isContractIdentityArtifactPath: (value) => new RegExp(`^[0-9a-f-]{36}/(document|document-back|frame-[0-2])$`).test(value) },
    "@/lib/operator/permissions": { operatorCan: (_role, capability) => capability === "credit" && canReview },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => admin },
    fetch: fetchImpl,
  }, { GO_BACKEND_INTERNAL_URL: goBackendURL });
  return { GET: () => GET(new Request(`https://app.invalid/api/operador/identidade/${id}/${artifact}`), { params: Promise.resolve({ id, artifact }) }), calls };
}

test("contract identity artifact forwards the verified reviewer session to Go", async () => {
  const requests = [];
  const s = setup({ goBackendURL: "http://go.internal:8080", fetchImpl: async (url, options) => {
    requests.push({ url: String(url), options });
    return new Response(null, { status: 302, headers: { Location: "https://storage.invalid/signed/document.jpg?download=&token=opaque", "Cache-Control": "no-store, private", "Referrer-Policy": "no-referrer" } });
  } });
  const response = await s.GET();
  assert.equal(response.status, 302);
  assert.equal(response.headers.get("location"), "https://storage.invalid/signed/document.jpg?download=&token=opaque");
  assert.equal(response.headers.get("cache-control"), "no-store, private");
  assert.match(requests[0].url, new RegExp(`/api/operador/identidade/${id}/${artifact}$`));
  assert.equal(requests[0].options.headers.authorization, `Bearer ${token}`);
  assert.equal(s.calls.length, 0);
});

test("contract identity artifact keeps audited Next fallback when Go is not configured", async () => {
  const s = setup();
  const response = await s.GET();
  assert.equal(response.status, 302);
  assert.equal(response.headers.get("location"), "https://storage.invalid/signed/document.jpg?download=&token=opaque");
  assert.deepEqual(s.calls, [{ rpc: "open_contract_identity_review_artifact", args: { p_id: id, p_artifact: artifact } }, {
    bucket: "contract-identity", path: `${id}/${artifact}`, ttl: 60, options: { download: true },
  }]);
});

test("review capability is checked before sending the identity artifact request to Go", async () => {
  let requests = 0;
  const s = setup({ goBackendURL: "http://go.internal:8080", canReview: false, fetchImpl: async () => { requests++; return new Response(null, { status: 302 }); } });
  const response = await s.GET();
  assert.equal(response.status, 403);
  assert.equal(requests, 0);
  assert.equal(s.calls.length, 0);
});
