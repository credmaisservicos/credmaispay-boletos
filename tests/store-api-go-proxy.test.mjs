import assert from "node:assert/strict";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";

test("store API list proxy forwards allowlisted headers and the selected resource/query", async () => {
  const calls = [];
  const { proxyStoreApiList } = loadTs("src/lib/store/api-go-proxy.ts", {
    "server-only": {},
    fetch: async (url, init) => {
      calls.push([String(url), init]);
      return new Response('{"data":[],"next_cursor":null}', { status: 200, headers: { "content-type": "application/json", "cache-control": "no-store", "set-cookie": "private=bad" } });
    },
  }, { GO_BACKEND_INTERNAL_URL: "http://go-backend:8080/base" });
  const request = new Request("https://qa-api.credcompras.com/api/v1/clientes?desde=2026-11-01T00%3A00%3A00-03%3A00&limite=10", {
    headers: { authorization: "Bearer cmp_test_example", "cf-connecting-ip": "192.0.2.10", cookie: "session=private" },
  });
  const response = await proxyStoreApiList(request, "clientes", async () => { throw new Error("Next fallback should not run"); });
  assert.equal(response.status, 200);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], "http://go-backend:8080/api/v1/clientes?desde=2026-11-01T00%3A00%3A00-03%3A00&limite=10");
  assert.deepEqual(Object.fromEntries(new Headers(calls[0][1].headers)), {
    authorization: "Bearer cmp_test_example", "cf-connecting-ip": "192.0.2.10",
  });
  assert.equal(calls[0][1].redirect, "manual");
  assert.equal(response.headers.get("set-cookie"), null);
});

test("store API list proxy retains the Next implementation when Go is not configured", async () => {
  let called = false;
  const { proxyStoreApiList } = loadTs("src/lib/store/api-go-proxy.ts", { "server-only": {} });
  const response = await proxyStoreApiList(new Request("https://qa-api.credcompras.com/api/v1/vendas"), "vendas", async () => {
    called = true;
    return Response.json({ data: [] });
  });
  assert.equal(called, true);
  assert.deepEqual(await response.json(), { data: [] });
});

test("store API proxy keeps catalog listing and SKU lookup paths distinct", async () => {
  const calls = [];
  const { proxyStoreApiList } = loadTs("src/lib/store/api-go-proxy.ts", {
    "server-only": {},
    fetch: async (url, init) => {
      calls.push([String(url), init]);
      return new Response("{}", { status: 200 });
    },
  }, { GO_BACKEND_INTERNAL_URL: "http://go-backend:8080" });
  await proxyStoreApiList(new Request("https://qa-api.credcompras.com/api/v1/catalogo?desde=2026-11-01T00%3A00%3A00Z"), "produtos", async () => Response.json({}));
  await proxyStoreApiList(new Request("https://qa-api.credcompras.com/api/v1/produtos?sku=00123"), "produtos", async () => Response.json({}));
  assert.equal(calls[0][0], "http://go-backend:8080/api/v1/catalogo?desde=2026-11-01T00%3A00%3A00Z");
  assert.equal(calls[1][0], "http://go-backend:8080/api/v1/produtos?sku=00123");
});

test("store API lookup proxy preserves the customer CPF and request protocol paths", async () => {
  const calls = [];
  const { proxyStoreApiLookup } = loadTs("src/lib/store/api-go-proxy.ts", {
    "server-only": {},
    fetch: async (url, init) => {
      calls.push([String(url), init]);
      return new Response("{}", { status: 200 });
    },
  }, { GO_BACKEND_INTERNAL_URL: "http://go-backend:8080" });
  await proxyStoreApiLookup(new Request("https://qa-api.credcompras.com/api/v1/clientes/19100000191"), async () => Response.json({}));
  await proxyStoreApiLookup(new Request("https://qa-api.credcompras.com/api/v1/solicitacoes/CMP-2026-0001"), async () => Response.json({}));
  assert.equal(calls[0][0], "http://go-backend:8080/api/v1/clientes/19100000191");
  assert.equal(calls[1][0], "http://go-backend:8080/api/v1/solicitacoes/CMP-2026-0001");
});
