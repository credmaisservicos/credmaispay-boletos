import assert from "node:assert/strict";
import test from "node:test";
import * as crypto from "node:crypto";
import * as net from "node:net";
import * as zod from "zod";
import { loadTs } from "./_ts-module.mjs";

const brand = loadTs("src/lib/credcompras.ts");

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
    "@/lib/credcompras": brand,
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

test("test keys reject every production hostname URL while live keys require the standard HTTPS origin", async () => {
  const ok = { data: { result: "ok", store_id: store, key_id: key } };
  const testEnv = { STORE_API_ENVIRONMENT: "test", APP_URL: "https://staging.sejacredmais.com" };
  const liveEnv = { STORE_API_ENVIRONMENT: "live", APP_URL: "https://crediario.sejacredmais.com",
    STORE_HOST: "loja.credcompras.com", STORE_HOST_ALIASES: "crediario.sejacredmais.com" };
  const liveRequest = request(token.replace("cmp_test_", "cmp_live_"));

  const staging = fixture(ok, testEnv, "https://staging.sejacredmais.com");
  assert.equal((await staging.authorize(request())).kind, "ok");
  for (const supabaseUrl of ["http://api.sejacredmais.com", "https://api.sejacredmais.com:8443"]) {
    const crossed = fixture(ok, testEnv, supabaseUrl);
    const live = fixture(ok, liveEnv, supabaseUrl);
    assert.deepEqual(await crossed.authorize(request()), { kind: "unavailable" });
    assert.deepEqual(await live.authorize(liveRequest), { kind: "unavailable" });
    assert.deepEqual(crossed.calls, []);
    assert.deepEqual(live.calls, []);
  }
  assert.equal((await fixture(ok, liveEnv, "https://api.sejacredmais.com").authorize(liveRequest)).kind, "ok");
});

test("the new app domain supports live API keys only with the production Supabase origin", async () => {
  const ok = { data: { result: "ok", store_id: store, key_id: key } };
  const liveEnv = { STORE_API_ENVIRONMENT: "live", APP_URL: "https://loja.credcompras.com",
    STORE_HOST: "loja.credcompras.com", STORE_HOST_ALIASES: "crediario.sejacredmais.com" };
  const liveRequest = request(token.replace("cmp_test_", "cmp_live_"));
  const live = fixture(ok, liveEnv, "https://api.credcompras.com");
  assert.equal((await live.authorize(liveRequest)).kind, "ok");
  assert.equal((await live.authorize(request())).kind, "unauthorized");
  const legacy = fixture(ok, liveEnv, "https://api.sejacredmais.com");
  assert.equal((await legacy.authorize(liveRequest)).kind, "ok");

  for (const storeHost of ["http://loja.credcompras.com", "loja.credcompras.com:8443", "loja.credcompras.com.example"]) {
    const invalid = fixture(ok, { ...liveEnv, STORE_HOST: storeHost }, "https://api.credcompras.com");
    assert.equal((await invalid.authorize(liveRequest)).kind, "unavailable");
    assert.deepEqual(invalid.calls, []);
  }
  const apiSandboxOnStore = fixture(ok, { ...liveEnv, NEXT_PUBLIC_SUPABASE_URL: "https://qa-api.credcompras.com" }, "https://qa-api.credcompras.com");
  assert.equal((await apiSandboxOnStore.authorize(liveRequest)).kind, "unavailable");
  assert.deepEqual(apiSandboxOnStore.calls, []);
});

test("scope, limits and invalid database responses remain distinct", async () => {
  assert.deepEqual(await fixture({ data: { result: "forbidden" } }).authorize(request()), { kind: "forbidden" });
  assert.deepEqual(await fixture({ data: { result: "limited", retry_after: 12 } }).authorize(request()), { kind: "limited", retryAfter: 12 });
  assert.deepEqual(await fixture({ data: { result: "limited", retry_after: -1 } }).authorize(request()), { kind: "unavailable" });
  assert.deepEqual(await fixture({ data: { result: "ok", store_id: "unverified" } }).authorize(request()), { kind: "unavailable" });
});
