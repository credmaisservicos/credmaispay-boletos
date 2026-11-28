import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";

const source = readFileSync(new URL("../public/cliente-sw.js", import.meta.url), "utf8");
const origin = "https://cliente.example.invalid";
const offline = new Response("Sem conexão");

function customerWorker(fetch, fallback = offline) {
  const handlers = new Map();
  const calls = [];
  const cache = {
    addAll: async (requests) => calls.push(["precache", ...requests]),
    match: async () => undefined,
    put: async (request) => calls.push(["saved", new URL(request.url).pathname]),
  };
  runInNewContext(source, {
    Request, Response, URL, fetch,
    self: {
      location: { origin },
      addEventListener: (name, callback) => handlers.set(name, callback),
      skipWaiting: () => calls.push(["skipWaiting"]),
      clients: { claim: () => calls.push(["claim"]) },
    },
    caches: {
      open: async (name) => { calls.push(["open", name]); return cache; },
      keys: async () => ["cliente-v1", "cliente-static-v2", "cliente-static-v3", "painel-offline-v1"],
      delete: async (name) => calls.push(["delete", name]),
      match: async (path, options) => { calls.push(["fallback", path, options.cacheName]); return fallback; },
    },
  });
  return {
    calls,
    lifecycle(name) {
      let done;
      handlers.get(name)({ waitUntil: (result) => { done = result; } });
      return done;
    },
    request(path, { method = "GET", mode = "navigate", destination = "" } = {}) {
      let response;
      handlers.get("fetch")({ request: { url: new URL(path, origin).href, method, mode, destination },
        respondWith: (result) => { response = result; } });
      return response;
    },
  };
}

test("customer app updates the offline notice and icon together and removes only old customer caches", async () => {
  const app = customerWorker(async () => { throw new TypeError("Network offline"); });
  await app.lifecycle("install");
  await app.lifecycle("activate");
  const [open, [event, ...assets], ...rest] = app.calls;
  assert.deepEqual(open, ["open", "cliente-static-v3"]);
  assert.equal(event, "precache");
  assert.deepEqual(assets.map((request) => new URL(request.url).pathname), ["/cliente-offline.html", "/brand/app-icon-192.png"]);
  assert.ok(assets.every((request) => request.credentials === "omit" && request.cache === "reload"));
  assert.deepEqual(rest, [["skipWaiting"], ["delete", "cliente-v1"], ["delete", "cliente-static-v2"], ["claim"]]);
  assert.equal(await app.request("/cliente/parcelas"), offline);
  assert.deepEqual(app.calls.at(-1), ["fallback", "/cliente-offline.html", "cliente-static-v3"]);
});

test("customer offline distinguishes network failure from HTTP errors and keeps payment requests out of the cache", async () => {
  const failed = new Response("Erro original", { status: 503 });
  const app = customerWorker(async () => failed);
  assert.equal(await app.request("/cliente/parcelas"), failed);
  assert.equal(app.request("/cliente/parcelas", { method: "POST" }), undefined);
  assert.equal(app.request("/cliente/parcelas", { mode: "cors" }), undefined);
  assert.equal(app.request("/api/cliente/parcelas.woff", { mode: "cors", destination: "font" }), undefined);
  for (const path of ["/api/cliente/sair", "/cliente-offline.html", "/pagamento", "https://other.example.invalid/cliente"]) {
    assert.equal(app.request(path), undefined);
  }
  assert.deepEqual(app.calls, []);
  const disconnected = customerWorker(async () => { throw new TypeError("Network offline"); }, null);
  assert.equal((await disconnected.request("/cliente")).type, "error");
});
