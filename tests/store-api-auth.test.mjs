import assert from "node:assert/strict";
import test from "node:test";
import * as crypto from "node:crypto";
import * as net from "node:net";
import * as zod from "zod";
import { loadTs } from "./_ts-module.mjs";

const token = `cmp_test_${"A".repeat(43)}`;
const store = "10000000-0000-4000-8000-000000000001";
const key = "10000000-0000-4000-8000-000000000002";
const request = (value = token, ip = "192.0.2.20") => new Request("https://example.invalid", { headers: {
  authorization: `Bearer ${value}`, "cf-connecting-ip": ip,
} });

function fixture(result, env = { STORE_API_ENVIRONMENT: "test", APP_URL: "http://127.0.0.1:3139" }, supabaseUrl = "http://127.0.0.1:54321") {
  const calls = [];
  const { authorizeStoreApi } = loadTs("src/lib/store/api-auth.ts", {
    "server-only": {}, "node:crypto": crypto, "node:net": net, zod,
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => ({ rpc: async (...args) => { calls.push(args); return result; } }) },
    "@/lib/supabase/env": { getServerSupabaseConfig: () => ({ url: supabaseUrl, secretKey: "fixture-server-key" }) },
  }, env);
  return { calls, authorize: source => authorizeStoreApi(source, "produtos:ler") };
}

test("auth sends digests and derives the unit only from the resolved key", async () => {
  const qa = fixture({ data: { result: "ok", store_id: store, key_id: key } });
  assert.deepEqual(await qa.authorize(request()), { kind: "ok", storeId: store, keyId: key });
  assert.deepEqual(qa.calls, [["authorize_store_api_request", {
    p_environment: "test", p_scope: "produtos:ler", p_key_hash: crypto.createHash("sha256").update(token).digest("hex"),
    p_origin_hash: crypto.createHmac("sha256", "fixture-server-key").update("store-api-origin:192.0.2.20").digest("hex"),
  }]]);
});

test("malformed credentials, no trusted address, disabled environments and test keys on production fail closed", async () => {
  const qa = fixture({ data: { result: "ok" } });
  assert.deepEqual(await qa.authorize(request("bad-token")), { kind: "unauthorized" });
  assert.deepEqual(await qa.authorize(request(token, "unknown")), { kind: "unavailable" });
  assert.deepEqual(await fixture({}, {}).authorize(request()), { kind: "unavailable" });
  const production = fixture({}, { STORE_API_ENVIRONMENT: "test", APP_URL: "https://crediario.sejacredmais.com" });
  const crossed = fixture({}, { STORE_API_ENVIRONMENT: "test", APP_URL: "https://staging.sejacredmais.com" }, "https://api.sejacredmais.com");
  assert.deepEqual(await production.authorize(request()), { kind: "unavailable" });
  assert.deepEqual(await crossed.authorize(request()), { kind: "unavailable" });
  assert.deepEqual(qa.calls, []);
  assert.deepEqual(production.calls, []);
  assert.deepEqual(crossed.calls, []);
});

test("scope, limits and invalid database responses remain distinct", async () => {
  assert.deepEqual(await fixture({ data: { result: "forbidden" } }).authorize(request()), { kind: "forbidden" });
  assert.deepEqual(await fixture({ data: { result: "limited", retry_after: 12 } }).authorize(request()), { kind: "limited", retryAfter: 12 });
  assert.deepEqual(await fixture({ data: { result: "limited", retry_after: -1 } }).authorize(request()), { kind: "unavailable" });
  assert.deepEqual(await fixture({ data: { result: "ok", store_id: "unverified" } }).authorize(request()), { kind: "unavailable" });
});

test("privileged clients and internal transport follow the configured runtime project", async () => {
  const env = {
    NEXT_PUBLIC_SUPABASE_URL: "https://staging.sejacredmais.com/",
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "staging-public-fixture",
    SUPABASE_SECRET_KEY: "staging-secret-fixture",
    SUPABASE_INTERNAL_URL: "http://staging-kong:8000/",
    SUPABASE_REST_INTERNAL_URL: "http://staging-rest:3000/",
  };
  const requests = [];
  const { getServerSupabaseConfig, serverFetch } = loadTs("src/lib/supabase/env.ts", {
    zod, fetch: async (url) => { requests.push(String(url)); return new Response(); },
  }, env);
  assert.deepEqual(getServerSupabaseConfig(), {
    url: env.NEXT_PUBLIC_SUPABASE_URL, publishableKey: env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, secretKey: env.SUPABASE_SECRET_KEY,
  });
  await serverFetch(new URL("https://staging.sejacredmais.com/rest/v1/rpc/authorize_store_api_request"));
  await serverFetch("https://staging.sejacredmais.com/storage/v1/object/example");
  await serverFetch("https://staging.sejacredmais.com.example.invalid/rest/v1/example");
  assert.deepEqual(requests, [
    "http://staging-rest:3000/rpc/authorize_store_api_request",
    "http://staging-kong:8000/storage/v1/object/example",
    "https://staging.sejacredmais.com.example.invalid/rest/v1/example",
  ]);
  delete env.NEXT_PUBLIC_SUPABASE_URL;
  assert.equal(getServerSupabaseConfig(), null);
});
