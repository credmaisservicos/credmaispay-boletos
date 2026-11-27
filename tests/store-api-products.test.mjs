import assert from "node:assert/strict";
import test from "node:test";
import * as zod from "zod";
import { loadTs } from "./_ts-module.mjs";

const storeId = "10000000-0000-4000-8000-000000000010";
const keyId = "10000000-0000-4000-8000-000000000020";
const product = { id: "10000000-0000-4000-8000-000000000030", name: "Pneu QA", sku: "00123", brand: null, barcode: "000202", price_cents: 9900, active: true };
const auth = { kind: "ok", storeId, keyId };
const apiHttp = loadTs("src/lib/store/api-http.ts", { "server-only": {} });

function fixture({ authorization = auth, response = { data: product } } = {}) {
  const calls = [];
  const { GET } = loadTs("src/app/api/v1/produtos/route.ts", {
    zod,
    "@/lib/store/api-auth": { authorizeStoreApi: async (_request, scope) => { calls.push(["auth", scope]); return authorization; } },
    "@/lib/store/api-http": apiHttp,
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => ({ rpc: async (...args) => { calls.push(args); return response; } }) },
  });
  return { calls, get: query => GET(new Request(`https://example.invalid/api/v1/produtos?${query}`)) };
}

test("catalog read uses the authenticated key and does not serialize unapproved fields", async () => {
  const qa = fixture({ response: { data: { ...product, cost_cents: 5000, store_id: storeId } } });
  const response = await qa.get(`sku=00123&unidade=${storeId}`);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(await response.json(), product);
  assert.deepEqual(qa.calls, [["auth", "produtos:ler"], ["read_store_api_product", { p_key_id: keyId, p_sku: "00123" }]]);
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
