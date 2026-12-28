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

test("store API GET proxy returns to Next when Go is unavailable", async () => {
  let fallbackCalled = false;
  const { proxyStoreApiList } = loadTs("src/lib/store/api-go-proxy.ts", {
    "server-only": {},
    fetch: async () => new Response(null, { status: 503 }),
  }, { GO_BACKEND_INTERNAL_URL: "http://go-backend:8080" });
  const response = await proxyStoreApiList(new Request("https://qa-api.credcompras.com/api/v1/vendas"), "vendas", async () => {
    fallbackCalled = true;
    return Response.json({ source: "next" });
  });
  assert.equal(fallbackCalled, true);
  assert.deepEqual(await response.json(), { source: "next" });
});

test("product import proxy forwards only the partner write contract and response headers", async () => {
  const calls = [];
  const env = { GO_BACKEND_INTERNAL_URL: "http://go-backend:8080" };
  const { proxyStoreApiImport } = loadTs("src/lib/store/api-go-proxy.ts", {
    "server-only": {},
    fetch: async (...args) => {
    calls.push(args);
    return new Response(JSON.stringify({ created: 1 }), { headers: { "cache-control": "no-store", "content-type": "application/json", "idempotency-replayed": "true" } });
  },
  }, env);
  const request = new Request("https://qa-api.credcompras.com/api/v1/produtos?modo=overwrite", {
    method: "POST", body: JSON.stringify({ name: "Pneu QA" }), headers: {
      authorization: "Bearer cmp_test_qa", "cf-connecting-ip": "192.0.2.10", "content-type": "application/json",
      "idempotency-key": "job-qa", cookie: "session=private", origin: "https://attacker.invalid",
    },
  });
  const response = await proxyStoreApiImport(request, "produtos", async () => { throw new Error("unexpected fallback"); });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("idempotency-replayed"), "true");
  assert.equal(calls.length, 1);
  assert.equal(String(calls[0][0]), "http://go-backend:8080/api/v1/produtos?modo=overwrite");
  assert.equal(calls[0][1].method, "POST");
  assert.equal(calls[0][1].duplex, "half");
  assert.equal(calls[0][1].headers.authorization, "Bearer cmp_test_qa");
  assert.equal(calls[0][1].headers["idempotency-key"], "job-qa");
  assert.equal(calls[0][1].headers.cookie, undefined);
  assert.equal(calls[0][1].headers.origin, undefined);
  assert.equal(await new Response(calls[0][1].body).text(), JSON.stringify({ name: "Pneu QA" }));
});

test("customer import proxy forwards the legal basis confirmation", async () => {
  const calls = [];
  const { proxyStoreApiImport } = loadTs("src/lib/store/api-go-proxy.ts", {
    "server-only": {},
    fetch: async (...args) => { calls.push(args); return new Response("{}", { headers: { "cache-control": "no-store" } }); },
  }, { GO_BACKEND_INTERNAL_URL: "http://go-backend:8080" });
  const request = new Request("https://qa-api.credcompras.com/api/v1/clientes", { method: "POST", body: "{}", headers: {
    "content-type": "application/json", "idempotency-key": "customer-qa", "x-legal-basis-confirmed": "true",
  } });
  await proxyStoreApiImport(request, "clientes", async () => { throw new Error("unexpected fallback"); });
  assert.equal(calls[0][1].headers["x-legal-basis-confirmed"], "true");
});
