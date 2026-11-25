import assert from "node:assert/strict";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";

const config = { url: "https://qa.invalid", publishableKey: "qa-public" };
function reader(fetch, configured = config) {
  return loadTs("src/lib/supabase/public-rpc-view.ts", {
    "@/lib/supabase/env": { getPublicSupabaseConfig: () => configured, serverFetch: fetch },
  }).readPublicRpc;
}

test("public views distinguish valid, expired and temporarily unavailable replies", async () => {
  for (const [response, expected] of [
    [Response.json({ data: 1 }), { status: "ok", data: { data: 1 } }],
    [Response.json(null), { status: "ok", data: null }],
    [new Response(null, { status: 503 }), { status: "unavailable" }],
    [new Response(null, { status: 401 }), { status: "unavailable" }],
    [new Response("invalid JSON"), { status: "unavailable" }],
  ]) {
    assert.deepEqual(await reader(async () => response)("portal_view", { p_token: "qa" }), expected);
  }
  assert.deepEqual(await reader(async () => { throw new Error("timeout"); })("portal_view", {}), { status: "unavailable" });
  assert.deepEqual(await reader(() => { assert.fail("missing config must not fetch"); }, null)("portal_view", {}), { status: "unavailable" });
});

test("public view reads use a public key and bypass shared caching", async () => {
  const read = reader(async (url, options) => {
    assert.equal(url, "https://qa.invalid/rest/v1/rpc/portal_view");
    assert.equal(options.cache, "no-store");
    assert.equal(options.headers.Authorization, "Bearer qa-public");
    assert.deepEqual(JSON.parse(options.body), { p_token: "qa" });
    return Response.json(null);
  });
  assert.deepEqual(await read("portal_view", { p_token: "qa" }), { status: "ok", data: null });
});
