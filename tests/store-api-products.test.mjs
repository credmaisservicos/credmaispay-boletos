import assert from "node:assert/strict";
import test from "node:test";
import * as zod from "zod";
import * as contract from "../src/lib/store/api-contract.ts";
import { loadTs } from "./_ts-module.mjs";

const storeId = "10000000-0000-4000-8000-000000000010";
const keyId = "10000000-0000-4000-8000-000000000020";
const product = { id: "10000000-0000-4000-8000-000000000030", name: "Pneu QA", sku: "00123", brand: null, barcode: "000202", price_cents: 9900, active: true };
const auth = { kind: "ok", storeId, keyId };
const apiHttp = loadTs("src/lib/store/api-http.ts", { "server-only": {}, "@/lib/store/api-contract": contract });

function fixture({ authorization = auth, response = { data: product }, proxyStoreApiList = (_request, _resource, fallback) => fallback(),
  proxyStoreApiImport = (_request, _resource, fallback) => fallback() } = {}) {
  const calls = [];
  const mocks = {
    zod,
    "server-only": {},
    "@/lib/http/bounded-body": loadTs("src/lib/http/bounded-body.ts"),
    "@/lib/store/api-auth": { authorizeStoreApi: async (_request, scope) => { calls.push(["auth", scope]); return authorization; } },
    "@/lib/store/api-http": apiHttp,
    "@/lib/store/api-go-proxy": { proxyStoreApiList, proxyStoreApiImport },
    "@/lib/store/api-contract": contract,
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => ({ rpc: async (...args) => { calls.push(args); return response; } }) },
  };
  const write = loadTs("src/lib/store/api-write.ts", mocks);
  const { GET, POST } = loadTs("src/app/api/v1/produtos/route.ts", { ...mocks, "@/lib/store/api-write": write });
  const { POST: postCustomer } = loadTs("src/app/api/v1/clientes/route.ts", { ...mocks, "@/lib/store/api-write": write });
  return { calls, get: query => GET(new Request(`https://example.invalid/api/v1/produtos?${query}`)),
    post: (body, key, query = "") => POST(new Request(`https://example.invalid/api/v1/produtos?${query}`, { method: "POST",
      body: JSON.stringify(body), headers: { "content-type": "application/json", ...(key ? { "idempotency-key": key } : {}) } })),
    customer: (body, confirm) => postCustomer(new Request("https://example.invalid/api/v1/clientes", { method: "POST", body: JSON.stringify(body),
      headers: { "content-type": "application/json", "idempotency-key": "customer-qa", ...(confirm ? { "x-legal-basis-confirmed": "true" } : {}) } })) };
}

test("catalog read uses the authenticated key and does not serialize unapproved fields", async () => {
  const qa = fixture({ response: { data: { ...product, cost_cents: 5000, store_id: storeId } } });
  const response = await qa.get(`sku=00123&unidade=${storeId}`);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(await response.json(), product);
  assert.deepEqual(qa.calls, [["auth", "produtos:ler"], ["read_store_api_product", { p_key_id: keyId, p_sku: "00123" }]]);
});

test("GET SKU lookup may proxy to Go while product import keeps its Next fallback", async () => {
  let proxied = false;
  const result = { import_id: product.id, created: 1, updated: 0, skipped: 0, rejected: 0, errors: [] };
  const qa = fixture({
    response: { data: { status: "completed", replayed: false, result } },
    proxyStoreApiList: async () => { proxied = true; return Response.json(product, { headers: { "Cache-Control": "no-store" } }); },
  });
  const response = await qa.get("sku=00123");
  assert.equal(proxied, true);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), product);
  assert.deepEqual(qa.calls, []);

  const post = await qa.post({ sku: "00123", name: "Pneu QA", price_cents: 9900 }, "job-qa");
  assert.equal(post.status, 200);
  assert.equal(qa.calls.at(-1)[0], "import_store_api_products");
});

test("authentication and configured limits gate data access and use problem details", async () => {
  for (const [authorization, status, code] of [
    [{ kind: "unauthorized" }, 401, "invalid_key"], [{ kind: "forbidden" }, 403, "insufficient_scope"],
    [{ kind: "limited", retryAfter: 10 }, 429, "rate_limit"], [{ kind: "unavailable" }, 503, "api_unavailable"],
  ]) {
    const qa = fixture({ authorization });
    const response = await qa.get("sku=00123");
    assert.equal(response.status, status);
    assert.match(response.headers.get("Content-Type"), /^application\/problem\+json/);
    assert.equal((await response.json()).code, code);
    assert.equal(response.headers.get("Retry-After"), status === 429 ? "10" : null);
    assert.equal(qa.calls.length, 1);
  }
});

test("malformed SKU, missing product and permission revoked after authentication remain distinct", async () => {
  assert.equal((await fixture().get("sku=00123&sku=00234")).status, 400);
  assert.equal((await fixture({ response: { data: null } }).get("sku=00123")).status, 404);
  assert.equal((await fixture({ response: { error: { code: "42501" } } }).get("sku=00123")).status, 403);
});

test("product writes require idempotency and return the same compact result on replay", async () => {
  const result = { import_id: product.id, created: 1, updated: 0, skipped: 0, rejected: 0, errors: [] };
  const qa = fixture({ response: { data: { status: "completed", replayed: true, result } } });
  const body = { sku: "00123", name: "Pneu QA", price_cents: 9900 };
  assert.equal((await qa.post(body, null)).status, 400);
  assert.equal(qa.calls.length, 1);
  assert.equal((await qa.post(Array.from({ length: 501 }, () => body), "job-qa")).status, 400);
  assert.equal((await qa.post({ name: "a".repeat(270000) }, "job-qa")).status, 413);
  const response = await qa.post(body, "job-qa");
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Idempotency-Replayed"), "true");
  assert.deepEqual(await response.json(), result);
  assert.deepEqual(qa.calls.at(-1), ["import_store_api_products", {
    p_key_id: keyId, p_idempotency_key: "job-qa", p_rows: [body], p_mode: "fill_missing",
  }]);
  assert.ok(qa.calls.filter(([operation]) => operation === "auth").every(([, scope]) => scope === "produtos:gravar"));
  const conflict = fixture({ response: { data: { status: "conflict" } } });
  const conflictResponse = await conflict.post([body], "job-qa", "modo=overwrite");
  assert.equal(conflictResponse.status, 409);
  assert.equal((await conflictResponse.json()).code, "idempotency_conflict");
});

test("only bearer-only API imports have a server-to-server exception to origin checks", async (t) => {
  t.mock.method(Date, "now", () => Date.parse("2027-01-02T03:00:00Z"));
  class NextResponse extends Response {
    static next() { return new NextResponse(); }
  }
  const env = { NODE_ENV: "production", STORE_HOST: "crediario.sejacredmais.com" };
  const appHosts = loadTs("src/lib/public-app-hosts.ts", {}, env);
  const maintenance = loadTs("src/lib/maintenance/year-end.ts", {}, env);
  const { proxy } = loadTs("src/proxy.ts", {
    "next/server": { NextResponse },
    "@/lib/supabase/env": { getPublicSupabaseConfig: () => null },
    "@/lib/public-app-hosts": appHosts,
    "@/lib/maintenance/year-end": maintenance,
    "@/lib/preview/demo-link": { demoTokenSecondsLeft: () => 0 },
    "@/lib/preview/policy.mjs": { shouldUsePreview: () => false },
  }, env);
  const send = (path, headers) => {
    const nextUrl = new URL(`https://crediario.sejacredmais.com${path}`);
    return proxy({ method: "POST", nextUrl, headers: new Headers(headers), cookies: { get: () => undefined, has: () => false } });
  };
  const authorization = `Bearer cmp_test_${"d".repeat(43)}`;
  assert.equal((await send("/api/v1/produtos", { authorization })).status, 200);
  assert.equal((await send("/api/v1/clientes", { authorization })).status, 200);
  assert.equal((await send("/api/v1/produtos", { authorization, cookie: "session=synthetic" })).status, 403);
  assert.equal((await send("/api/v1/produtos", { authorization, origin: "https://other.sejacredmais.com" })).status, 403);
  assert.equal((await send("/api/cliente/codigo", { authorization })).status, 403);
});

test("customer imports require affirmative legal basis and report only compact results", async () => {
  const result = { import_id: product.id, created: 1, updated: 0, skipped: 0, rejected: 0, errors: [] };
  const qa = fixture({ response: { data: { status: "completed", replayed: false, result } } });
  const body = { cpf: "19100000191", full_name: "Cliente QA", phone: "11900000000" };
  const denied = await qa.customer(body, false);
  assert.equal(denied.status, 400);
  assert.equal((await denied.json()).code, "legal_basis_required");
  assert.deepEqual(qa.calls, [["auth", "clientes:gravar"]]);
  const response = await qa.customer(body, true);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), result);
  assert.deepEqual(qa.calls.at(-1), ["import_store_api_customers", { p_key_id: keyId, p_idempotency_key: "customer-qa", p_rows: [body],
    p_mode: "fill_missing", p_basis_confirmed: true }]);
});
