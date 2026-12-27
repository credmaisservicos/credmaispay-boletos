import assert from "node:assert/strict";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";

test("catalog route forwards only the public API credential and client IP to the internal Go service", async () => {
  const oldFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push([String(url), init]);
    return new Response('{"data":[],"next_cursor":null}', { status: 200, headers: { "content-type": "application/json", "cache-control": "no-store", "set-cookie": "private=bad" } });
  };
  try {
    const { GET } = loadTs("src/app/api/v1/catalogo/route.ts", {
      "@/lib/store/api-read": { listStoreApiResources: () => { throw new Error("Next fallback should not run"); } },
    }, { GO_BACKEND_INTERNAL_URL: "http://go-backend:8080/base" });
    const request = new Request("https://qa-api.credcompras.com/api/v1/catalogo?desde=2026-11-01T00%3A00%3A00-03%3A00&limite=10", {
      headers: { authorization: "Bearer cmp_test_example", "cf-connecting-ip": "192.0.2.10", cookie: "session=private" },
    });
    const response = await GET(request);
    assert.equal(response.status, 200);
    assert.equal(calls.length, 1);
    assert.equal(calls[0][0], "http://go-backend:8080/api/v1/catalogo?desde=2026-11-01T00%3A00%3A00-03%3A00&limite=10");
    assert.deepEqual(Object.fromEntries(new Headers(calls[0][1].headers)), {
      authorization: "Bearer cmp_test_example", "cf-connecting-ip": "192.0.2.10",
    });
    assert.equal(calls[0][1].redirect, "manual");
    assert.equal(response.headers.get("set-cookie"), null);
  } finally {
    globalThis.fetch = oldFetch;
  }
});

test("catalog route retains the Next implementation when Go forwarding is not configured", async () => {
  const request = new Request("https://qa-api.credcompras.com/api/v1/catalogo?desde=2026-11-01T00%3A00%3A00-03%3A00");
  const { GET } = loadTs("src/app/api/v1/catalogo/route.ts", {
    "@/lib/store/api-read": { listStoreApiResources: async (_request, resource) => Response.json({ resource }) },
  });
  assert.deepEqual(await (await GET(request)).json(), { resource: "produtos" });
});
