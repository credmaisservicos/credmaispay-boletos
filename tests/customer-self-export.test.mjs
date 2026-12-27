import assert from "node:assert/strict";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";

test("customer self export forwards the HttpOnly session and preserves the download", async () => {
  const calls = [];
  const { GET } = loadTs("src/app/api/cliente/meus-dados/route.ts", {
    "@/lib/customer/session": {
      customerToken: async () => "A".repeat(43),
      customerRpc: async () => { throw new Error("Next RPC should not run after a valid Go response"); },
    },
    fetch: async (url, init) => {
      calls.push({ url: String(url), init });
      return new Response('{\n  "cpf": "00000000000",\n  "cadastro": []\n}', { status: 200, headers: {
        "content-type": "application/json; charset=utf-8",
        "content-disposition": 'attachment; filename="meus-dados-credmaispay.json"',
        "cache-control": "no-store",
      } });
    },
  }, { GO_BACKEND_INTERNAL_URL: "http://go-backend.internal:8080" });
  const response = await GET();
  assert.equal(calls.length, 1);
  assert.equal(new URL(calls[0].url).pathname, "/api/cliente/meus-dados");
  assert.equal(calls[0].init.headers.authorization, `Bearer ${"A".repeat(43)}`);
  assert.equal(calls[0].init.cache, "no-store");
  assert.equal(calls[0].init.redirect, "manual");
  assert.ok(calls[0].init.signal instanceof AbortSignal);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-disposition"), 'attachment; filename="meus-dados-credmaispay.json"');
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(await response.json(), { cpf: "00000000000", cadastro: [] });
});

test("customer self export falls back to its existing RPC when Go is unavailable", async () => {
  const { GET } = loadTs("src/app/api/cliente/meus-dados/route.ts", {
    "@/lib/customer/session": {
      customerToken: async () => "A".repeat(43),
      customerRpc: async (name, args) => {
        assert.equal(name, "customer_self_export");
        assert.equal(args.p_token, "A".repeat(43));
        return { cpf: "00000000000", cadastro: [] };
      },
    },
    fetch: async () => new Response("Unavailable", { status: 503 }),
  }, { GO_BACKEND_INTERNAL_URL: "http://go-backend.internal:8080" });
  const response = await GET();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(await response.json(), { cpf: "00000000000", cadastro: [] });
});

test("customer self export does not call Go or the RPC without a session token", async () => {
  const { GET } = loadTs("src/app/api/cliente/meus-dados/route.ts", {
    "@/lib/customer/session": {
      customerToken: async () => null,
      customerRpc: async () => { throw new Error("RPC should not run without a token"); },
    },
    fetch: async () => { throw new Error("Go should not run without a token"); },
  }, { GO_BACKEND_INTERNAL_URL: "http://go-backend.internal:8080" });
  const response = await GET();
  assert.equal(response.status, 401);
  assert.equal(await response.text(), "Entre no app para baixar seus dados.");
});
