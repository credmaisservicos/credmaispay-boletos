import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { loadTs } from "./_ts-module.mjs";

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
      keys: async () => ["cliente-v1", "cliente-static-v2", "cliente-static-v3", "cliente-static-v4", "painel-offline-v1"],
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
  assert.deepEqual(open, ["open", "cliente-static-v5"]);
  assert.equal(event, "precache");
  assert.deepEqual(assets.map((request) => new URL(request.url).pathname), ["/cliente-offline.html", "/brand/credcompras-192.png"]);
  assert.ok(assets.every((request) => request.credentials === "omit" && request.cache === "reload"));
  assert.deepEqual(rest, [["skipWaiting"], ["delete", "cliente-v1"], ["delete", "cliente-static-v2"], ["delete", "cliente-static-v3"], ["delete", "cliente-static-v4"], ["claim"]]);
  assert.equal(await app.request("/cliente/parcelas"), offline);
  assert.deepEqual(app.calls.at(-1), ["fallback", "/cliente-offline.html", "cliente-static-v5"]);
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

test("customer login renews its offline marker and customer logout expires it", async () => {
  const offlineCode = loadTs("src/lib/customer/offline-code.ts");
  const cookie = offlineCode.CUSTOMER_OFFLINE_COOKIE;
  const result = () => {
    const cookies = new Map();
    return { cookies: { set: (name, value, options) => cookies.set(name, { value, options }) }, recorded: cookies };
  };
  const next = { NextResponse: { json: result, redirect: result } };
  const session = loadTs("src/lib/customer/session.ts", {
    react: { cache: fn => fn }, "next/server": next, "./offline-code": offlineCode,
    "@/lib/logger": { logger: { warn() {} } },
  });
  const admin = { rpc: async () => ({ error: null }) };
  const first = (await session.finishCustomerLogin(admin, "synthetic-auth-token", false)).recorded.get(cookie);
  const other = (await session.finishCustomerLogin(admin, "synthetic-new-token", true)).recorded.get(cookie);
  assert.match(first.value, /^\d{10}\.[A-Za-z0-9_-]{43}$/);
  assert.notEqual(first.value, other.value);
  assert.equal(first.options.httpOnly, false);
  assert.equal(first.options.secure, true);
  assert.equal(first.options.maxAge, undefined);
  assert.equal(other.options.maxAge, 30 * 86400);
  assert.ok(Math.abs(Number(first.value.split(".")[0]) - Date.now() / 1000 - 12 * 3600) <= 2);
  const unavailable = { rpc: async () => ({ error: { code: "unavailable" } }) };
  const withoutExtension = (await session.finishCustomerLogin(unavailable, "synthetic-new-token", true)).recorded.get(cookie);
  assert.equal(withoutExtension.options.maxAge, 0);
  const logout = loadTs("src/app/api/cliente/sair/route.ts", {
    "next/server": next,
    "@/lib/customer/offline-code": offlineCode,
    "@/lib/customer/session": { ...session, customerToken: async () => null },
    "@/lib/customer/registration": { registrationToken: async () => null },
    "@/lib/public-origin": { publicOrigin: () => origin },
  });
  const signedOut = await logout.POST(new Request(origin + "/api/cliente/sair", { method: "POST" }));
  assert.equal(signedOut.recorded.get(cookie).options.maxAge, 0);
});

test("offline payment code is only rendered for the current unexpired session marker", () => {
  const html = readFileSync(new URL("../public/cliente-offline.html", import.meta.url), "utf8");
  const script = /<script>([\s\S]*?)<\/script>/.exec(html)[1];
  const timestamp = Math.floor(Date.now() / 1000);
  const marker = (time, id) => `${time}.${id.repeat(43)}`;
  const current = marker(timestamp + 3600, "a");
  const stale = marker(timestamp - 1, "b");
  const code = { value: "" };
  const details = { style: {}, open: true, addEventListener() {} };
  const callbacks = new Map();
  let timer;
  let saved = { marker: current, value: "codigo-sintetico", at: new Date().toISOString() };
  const document = {
    cookie: "__Host-cmp_cliente_offline=" + current,
    getElementById: (id) => id === "last" ? details : id === "last-code" ? code : {},
    addEventListener: (event, callback) => callbacks.set(event, callback),
  };
  runInNewContext(script, {
    document, localStorage: { getItem: () => JSON.stringify(saved) }, window: { addEventListener: () => {} },
    setTimeout: (callback, delay) => { assert.ok(delay <= 1000); timer = callback; }, clearTimeout: () => { timer = undefined; },
  });
  assert.equal(code.value, "codigo-sintetico");
  assert.equal(details.style.display, "block");
  for (const next of ["", marker(timestamp + 3600, "x"), stale]) {
    document.cookie = next && "__Host-cmp_cliente_offline=" + next;
    if (timer) timer();
    else callbacks.get("visibilitychange")();
    assert.equal(code.value, "");
    assert.equal(details.style.display, "none");
  }
  document.cookie = "__Host-cmp_cliente_offline=" + current;
  saved = { value: "codigo-legado-sem-sessao" };
  callbacks.get("visibilitychange")();
  assert.equal(code.value, "");
});

test("customer logout revokes through Go when available and keeps the Next fallback", async () => {
  const calls = [];
  const cleared = [];
  const session = { customerToken: async () => "A".repeat(43), customerRpc: async (...args) => calls.push(args) };
  const registration = { registrationToken: async () => "R".repeat(43) };
  const modules = {
    "next/server": { NextResponse: { redirect: (url, status) => Object.assign(new Response(null, { status }), { location: String(url), cookies: { set: (...args) => cleared.push(args) } }) } },
    "@/lib/customer/offline-code": { CUSTOMER_OFFLINE_COOKIE: "offline", CUSTOMER_OFFLINE_COOKIE_OPTIONS: { httpOnly: false, secure: true, sameSite: "lax", path: "/" } },
    "@/lib/customer/session": { CUSTOMER_COOKIE: "customer", CUSTOMER_COOKIE_OPTIONS: { httpOnly: true, secure: true, sameSite: "lax", path: "/" }, LEGACY_CUSTOMER_COOKIE: "legacy", ...session, sha256: value => `hash:${value}` },
    "@/lib/customer/registration": { REGISTRATION_COOKIE: "registration", REGISTRATION_COOKIE_OPTIONS: { httpOnly: true, secure: true, sameSite: "lax", path: "/" }, ...registration, registrationSessionRpc: async (...args) => calls.push(args) },
    "@/lib/customer/demo": { CUSTOMER_DEMO_COOKIE: "demo" },
    "@/lib/public-origin": { publicOrigin: () => origin },
  };
  const go = loadTs("src/app/api/cliente/sair/route.ts", { ...modules, fetch: async (url, init) => {
      assert.equal(new URL(url).pathname, "/api/cliente/sair");
      assert.equal(init.method, "POST");
      assert.equal(init.headers.authorization, `Bearer ${"A".repeat(43)}`);
      assert.equal(init.redirect, "manual");
      return new Response(null, { status: 204 });
    } }, { GO_BACKEND_INTERNAL_URL: "http://go-backend.internal:8080" });
  await go.POST(new Request(origin + "/api/cliente/sair", { method: "POST" }));
  assert.deepEqual(calls, [["end_customer_registration", "hash:" + "R".repeat(43)]]);
  assert.deepEqual(cleared.map(([name]) => name), ["customer", "legacy", "offline", "demo", "registration"]);
  assert.ok(cleared.every(([, value, options]) => value === "" && options.maxAge === 0));

  calls.length = 0;
  const fallback = loadTs("src/app/api/cliente/sair/route.ts", {
    ...modules,
    "@/lib/customer/registration": { ...modules["@/lib/customer/registration"], registrationToken: async () => null },
    fetch: async () => { throw new Error("offline"); },
  }, { GO_BACKEND_INTERNAL_URL: "http://go-backend.internal:8080" });
  await fallback.POST(new Request(origin + "/api/cliente/sair", { method: "POST" }));
  assert.deepEqual(calls, [["customer_logout", { p_token: "A".repeat(43) }]]);

  let cancelled = false;
  calls.length = 0;
  const rejectedResponse = loadTs("src/app/api/cliente/sair/route.ts", {
    ...modules,
    "@/lib/customer/registration": { ...modules["@/lib/customer/registration"], registrationToken: async () => null },
    fetch: async () => new Response(new ReadableStream({ cancel: () => { cancelled = true; } }), { status: 503 }),
  }, { GO_BACKEND_INTERNAL_URL: "http://go-backend.internal:8080" });
  await rejectedResponse.POST(new Request(origin + "/api/cliente/sair", { method: "POST" }));
  assert.equal(cancelled, true);
  assert.deepEqual(calls, [["customer_logout", { p_token: "A".repeat(43) }]]);
});
