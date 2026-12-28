import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest, NextResponse } from "next/server.js";
import { loadTs } from "./_ts-module.mjs";

const store = "https://store.example.test";
const operator = "https://operator.example.test";
function buildProxy(env = { NODE_ENV: "production", STORE_HOST: new URL(store).host, ADMIN_HOST: new URL(operator).host }) {
  const appHosts = loadTs("src/lib/public-app-hosts.ts", {}, env);
  const maintenance = loadTs("src/lib/maintenance/year-end.ts", {}, env);
  return loadTs("src/proxy.ts", {
    "next/server": { NextResponse },
    "@/lib/supabase/env": { getPublicSupabaseConfig: () => null },
    "@/lib/public-app-hosts": appHosts,
    "@/lib/maintenance/year-end": maintenance,
    "@/lib/preview/demo-link": { demoTokenSecondsLeft: () => 0, DEMO_PASS_COOKIE: "demo" },
    "@/lib/preview/policy.mjs": { shouldUsePreview: () => false, PREVIEW_ROLE_COOKIE: "role", PREVIEW_BROWSER_COOKIE: "browser" },
    "@/lib/ui/theme": loadTs("src/lib/ui/theme.ts"),
  }, env).proxy;
}

test("protected write routes accept only a trusted browser origin before opening a session", async (t) => {
  // This contract test covers normal operation after the scheduled maintenance page expires.
  t.mock.method(Date, "now", () => Date.parse("2027-01-02T03:00:00Z"));
  const proxy = buildProxy();
  const holidayPage = await proxy(new NextRequest(`${store}/recesso`));
  assert.equal(holidayPage.status, 200);
  assert.equal(holidayPage.headers.get("x-middleware-rewrite"), null);
  for (const path of ["/api/cliente/sair", "/api/suporte/anexo", "/c/public/pix", "/pagar/public/pix"]) {
    for (const origin of ["https://other.example.test", "null", undefined]) {
      const request = new NextRequest(`${store}${path}`, { method: "POST", headers: origin ? { Origin: origin } : {} });
      assert.equal((await proxy(request)).status, 403, `${path}: ${origin}`);
    }
    for (const origin of [store, operator]) {
      const request = new NextRequest(`${store}${path}`, { method: "POST", headers: { Origin: origin } });
      assert.equal((await proxy(request)).status, 200, `${path}: ${origin}`);
    }
  }
});

test("maintenance blocks non-admin panels and APIs while preserving operator, cron and webhook routes", async (t) => {
  t.mock.method(Date, "now", () => Date.parse("2026-12-24T12:00:00Z"));
  const proxy = buildProxy();
  const page = await proxy(new NextRequest(`${store}/loja`));
  assert.equal(page.headers.get("x-middleware-rewrite"), `${store}/recesso`);
  const action = await proxy(new NextRequest(`${store}/c/public/pix`, { method: "POST", headers: { Origin: store } }));
  assert.equal(action.status, 503);
  const invalidOrigin = await proxy(new NextRequest(`${store}/c/public/pix`, { method: "POST", headers: { Origin: "https://other.example.test" } }));
  assert.equal(invalidOrigin.status, 403);
  for (const path of ["/api/v1/produtos", "/api/cliente/sair"]) {
    const response = await proxy(new NextRequest(`${store}${path}`, { method: "POST", headers: { Origin: store } }));
    assert.equal(response.status, 503, path);
    assert.equal(response.headers.get("cache-control"), "no-store");
  }
  for (const path of ["/api/webhooks/asaas", "/api/cron/notificacoes", "/api/ready"]) {
    assert.equal((await proxy(new NextRequest(`${store}${path}`, { method: "POST", headers: { Origin: store } }))).status, 200, path);
  }
  const adminHome = await proxy(new NextRequest(`${operator}/`));
  assert.equal(adminHome.status, 200);
  assert.equal(adminHome.headers.get("x-middleware-rewrite"), null);
  for (const path of ["/operador/conta", "/entrar", "/api/operador/anexo/abc", "/api/consultas/abc/pdf"]) {
    const response = await proxy(new NextRequest(`${operator}${path}`));
    assert.equal(response.status, 200, path);
    assert.equal(response.headers.get("x-middleware-rewrite"), null, path);
  }
  const partnerApi = await proxy(new NextRequest("https://api.example.test/api/v1/catalogo"));
  assert.equal(partnerApi.status, 503);
  const nonOperatorPanel = await proxy(new NextRequest(`${operator}/loja`));
  assert.equal(nonOperatorPanel.headers.get("x-middleware-rewrite"), `${operator}/recesso`);
});

test("holiday rewrite uses the internal HTTP origin behind a TLS reverse proxy", async (t) => {
  t.mock.method(Date, "now", () => Date.parse("2026-12-24T12:00:00Z"));
  const proxy = buildProxy();
  const request = new NextRequest("https://localhost:3200/loja", {
    headers: {
      "X-Forwarded-Host": new URL(store).host,
      "X-Forwarded-Proto": "https",
    },
  });
  const page = await proxy(request);
  assert.equal(page.headers.get("x-middleware-rewrite"), "http://localhost:3200/recesso");
});

test("single-host deployments allow only the configured HTTPS origin for writes", async (t) => {
  t.mock.method(Date, "now", () => Date.parse("2027-01-02T03:00:00Z"));
  const staging = "https://staging.example.test";
  const send = (proxy, origin) => proxy(new NextRequest("http://127.0.0.1:3000/api/contratos/aceite", {
    method: "POST", headers: { Origin: origin, "X-Forwarded-Host": new URL(staging).host },
  }));
  const single = buildProxy({ NODE_ENV: "production", APP_URL: staging });
  assert.equal((await send(single, staging)).status, 200);
  assert.equal((await send(single, "https://other.example.test")).status, 403);
  assert.equal((await send(buildProxy({ NODE_ENV: "production", APP_URL: "not a URL" }), staging)).status, 403);
  const split = buildProxy({ NODE_ENV: "production", STORE_HOST: new URL(store).host, ADMIN_HOST: new URL(operator).host, APP_URL: staging });
  assert.equal((await send(split, staging)).status, 403);
});

test("reads proceed without an origin, as do webhook and cron writes with their own authentication", async () => {
  const proxy = buildProxy();
  for (const [method, path] of [["GET", "/pagar/public"], ["POST", "/api/webhooks/asaas"], ["POST", "/api/cron/notificacoes"]]) {
    assert.equal((await proxy(new NextRequest(`${store}${path}`, { method }))).status, 200);
  }
});

test("development accepts only the exact loopback origin for local routes", async () => {
  const proxy = buildProxy({ NODE_ENV: "development" });
  const local = "http://127.0.0.1:3000";
  for (const [origin, status] of [[local, 200], ["http://127.0.0.1:3001", 403], ["https://other.example.test", 403]]) {
    assert.equal((await proxy(new NextRequest(`${local}/api/ficha/synthetic`, { method: "POST", headers: { Host: "127.0.0.1:3000", Origin: origin } }))).status, status);
  }
});

test("private pages send a fresh report-only CSP nonce without changing static pages or APIs", async (t) => {
  t.mock.method(Date, "now", () => Date.parse("2027-01-02T03:00:00Z"));
  const proxy = buildProxy({ NODE_ENV: "production", NEXT_PUBLIC_SUPABASE_URL: "https://db.example.test" });
  const page = path => proxy(new NextRequest(`${store}${path}`, { headers: { Accept: "text/html" } }));
  const first = await page("/entrar");
  const report = first.headers.get("content-security-policy-report-only");
  assert.match(report, /script-src 'self' 'nonce-[^']+' 'strict-dynamic'/);
  assert.match(report, /'sha256-[^']+'/);
  assert.match(report, /connect-src 'self' https:\/\/db\.example\.test wss:\/\/db\.example\.test/);
  assert.equal(first.headers.get("x-middleware-request-content-security-policy-report-only"), report);
  assert.equal(first.headers.has("content-security-policy"), false);
  const cacheDirectives = first.headers.get("cache-control").split(", ");
  assert.ok(cacheDirectives.includes("no-store"));
  assert.ok(cacheDirectives.includes("no-transform"));
  assert.notEqual((await page("/loja")).headers.get("content-security-policy-report-only"), report);
  for (const path of ["/api/ready", "/crediario-digital", "/privacidade"]) {
    const response = await page(path);
    assert.equal(response.headers.has("content-security-policy-report-only"), false);
    assert.equal(response.headers.has("cache-control"), false);
  }
});

test("JSON writes require the JSON media type and retain the byte limit", async () => {
  const { readBoundedJson, BodyTooLargeError } = loadTs("src/lib/http/bounded-body.ts");
  const request = (type) => new Request(`${store}/api/ficha/synthetic`, {
    method: "POST", headers: { "Content-Type": type }, body: "{\"ok\":true}",
  });
  await assert.rejects(readBoundedJson(request("text/plain"), 50), TypeError);
  await assert.rejects(readBoundedJson(request("application/json"), 5), BodyTooLargeError);
  assert.deepEqual(await readBoundedJson(request("application/json; charset=UTF-8"), 50), { ok: true });
});

test("customer session prefers the host cookie and accepts the old name only during the release transition", async (t) => {
  const now = Date.parse("2026-11-27T00:00:00Z");
  t.mock.method(Date, "now", () => now);
  const legacy = "L".repeat(43);
  const current = "C".repeat(43);
  const read = (data, cutoff) => loadTs("src/lib/customer/session.ts", {
    react: { cache: fn => fn },
    "next/headers": { cookies: async () => ({ get: name => data[name] && { value: data[name] } }) },
  }, { CUSTOMER_LEGACY_COOKIE_UNTIL: cutoff }).customerToken();
  assert.equal(await read({ cmp_cliente: legacy }, "2026-12-26T00:00:00Z"), legacy);
  assert.equal(await read({ cmp_cliente: legacy, "__Host-cmp_cliente": current }, "2026-12-26T00:00:00Z"), current);
  assert.equal(await read({ cmp_cliente: legacy }, "2026-11-26T00:00:00Z"), null);
  assert.equal(await read({ cmp_cliente: legacy }, "2027-02-01T00:00:00Z"), null);
  assert.equal(await read({ "__Host-cmp_cliente": current }), current);
});

test("store signup links with a token are never indexed, cached or referred", async () => {
  const proxy = buildProxy();
  for (const path of [`/cadastro-loja/${"a".repeat(32)}`, `/cadastro-loja/acompanhar/${"B".repeat(32)}`]) {
    const response = await proxy(new NextRequest(`${store}${path}`, { headers: { accept: "text/html" } }));
    assert.equal(response.headers.get("referrer-policy"), "no-referrer", path);
    assert.equal(response.headers.get("x-robots-tag"), "noindex, nofollow", path);
    assert.match(response.headers.get("cache-control") ?? "", /no-store/, path);
  }
  const plain = await proxy(new NextRequest(`${store}/cadastro-loja`, { headers: { accept: "text/html" } }));
  assert.equal(plain.headers.get("referrer-policy"), null);
});
