import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";

const source = readFileSync(new URL("../public/painel-sw.js", import.meta.url), "utf8");
const origin = "https://painel.example.invalid";
const offline = new Response("Sem conexão", { status: 503 });

function worker(fetch, offlineResponse = offline) {
  const handlers = new Map(), precache = [], reads = [];
  const cache = { add: async (path) => { precache.push(path); } };
  runInNewContext(source, {
    Request, Response, URL, fetch,
    self: { location: { origin }, addEventListener: (name, fn) => handlers.set(name, fn), skipWaiting() {} },
    caches: { open: async () => cache, match: async (...args) => { reads.push(args); return offlineResponse; } },
  });
  return {
    precache, reads,
    install() { let done; handlers.get("install")({ waitUntil: (result) => { done = result; } }); return done; },
    request(path, { method = "GET", mode = "navigate" } = {}) {
      let response;
      handlers.get("fetch")({ request: { url: new URL(path, origin).href, method, mode }, respondWith(result) { response = result; } });
      return response;
    },
  };
}

test("offline precaches only the public notice and applies it to a failed panel navigation", async () => {
  const app = worker(async () => { throw new TypeError("Network offline"); });
  await app.install();
  assert.deepEqual(app.precache.map((request) => new URL(request.url).pathname), ["/painel-offline.html"]);
  assert.equal(app.precache[0].credentials, "omit");
  for (const path of ["/loja/solicitacoes", "/operador/caixa", "/unidades", "/rua/comissoes"]) {
    assert.equal(await app.request(path), offline);
  }
  assert.ok(app.reads.every(([path]) => path === "/painel-offline.html"));
});

test("offline never intercepts writes, other areas or background API and leaves HTTP errors intact", async () => {
  const failed = new Response("erro original", { status: 503 });
  const app = worker(async () => failed);
  assert.equal(await app.request("/operador/caixa"), failed);
  assert.equal(app.request("/loja/solicitacoes", { method: "POST" }), undefined);
  assert.equal(app.request("/loja/solicitacoes", { mode: "cors" }), undefined);
  for (const path of ["/cliente/inicio", "/api/ready", "/c/token", "/pagar/token", "https://other.example.invalid/loja"]) {
    assert.equal(app.request(path), undefined);
  }
  assert.deepEqual(app.reads, []);
});
