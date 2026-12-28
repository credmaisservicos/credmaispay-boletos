import assert from "node:assert/strict";
import test from "node:test";
import { checkAvailability, notifyAvailabilityFailure } from "../deploy/monitor-externo.mjs";

const ready = '{"ready":true}';
const updates = "<main>Sistema em atualização</main>";
const login = '<main class="auth-page">Entrar</main>';
const customerLogin = '<main class="auth-page capp-login">Entrar</main>';
const site = '<title>CredCompras | Credi\u00e1rio para sua loja</title>';
const openapi = '{"openapi":"3.1.0"}';

function fakeHost({ maintenance = false, readyBody = ready, loginBody = login, apiStatus = 401 } = {}) {
  return async (url, options) => {
    assert.equal(options.redirect, "manual");
    assert.equal(options.cache, "no-store");
    if (url.endsWith("/rest/v1/")) return new Response(null, { status: apiStatus });
    if (maintenance) return new Response(updates, { status: 503 });
    if (url === "https://credcompras.com/") return new Response(site);
    if (url.endsWith("/api/v1/openapi.json")) return new Response(openapi);
    return new Response(url.endsWith("/api/ready") ? readyBody : loginBody);
  };
}

test("live external monitoring proves both panels, the API boundary and readiness", async () => {
  const result = await checkAvailability("live", fakeHost());
  assert.equal(result.status, "healthy");
  assert.deepEqual(result.checks.map(({ http }) => http), [200, 200, 200, 200, 200, 401, 200, 200, 200, 401, 200]);
  assert.ok(result.checks.every(({ status }) => status === "available"));
});

test("live external monitoring accepts customer login pages with additional classes", async () => {
  const result = await checkAvailability("live", fakeHost({ loginBody: customerLogin }));
  assert.equal(result.status, "healthy");
  assert.deepEqual(result.checks.filter(({ name }) => name.startsWith("cliente-")).map(({ status }) => status), ["available", "available"]);
});

test("live external monitoring requires auth-page as an HTML class token", async () => {
  for (const loginBody of ['<main data-class="auth-page">Entrar</main>', '<main class="customer-auth-page">Entrar</main>']) {
    const result = await checkAvailability("live", fakeHost({ loginBody }));
    assert.equal(result.status, "failed");
    assert.deepEqual(result.checks.filter(({ status }) => status === "failed").map(({ name }) => name), ["operador-novo", "loja-nova", "cliente-novo", "operador", "loja", "cliente-alias"]);
  }
});

test("planned maintenance distinguishes a masked readiness response from health", async () => {
  const result = await checkAvailability("maintenance", fakeHost({ maintenance: true }));
  assert.equal(result.status, "maintenance");
  assert.deepEqual(result.checks.map(({ status }) => status), ["maintenance", "maintenance", "maintenance", "maintenance", "maintenance", "available", "maintenance", "maintenance", "maintenance", "available", "not_observable"]);
  assert.equal((await checkAvailability("live", fakeHost({ maintenance: true }))).status, "failed");
});

test("a failed readiness or anonymous API exposure is redacted and notifies the configured webhook", async () => {
  const report = await checkAvailability("live", fakeHost({ readyBody: "private diagnostic", apiStatus: 200 }));
  assert.equal(report.status, "failed");
  assert.deepEqual(report.checks.filter(({ status }) => status === "failed").map(({ name }) => name), ["supabase-novo", "api", "prontidao"]);
  const url = "https://alerts.example.invalid/receive";
  const delivered = await notifyAvailabilityFailure(report, { url, token: "synthetic", fetcher: async (destination, request) => {
    assert.equal(destination.href, url);
    assert.equal(request.method, "POST");
    assert.equal(request.redirect, "manual");
    assert.equal(request.headers.Authorization, "Bearer synthetic");
    assert.deepEqual(JSON.parse(request.body), report);
    assert.doesNotMatch(request.body, /private diagnostic|synthetic/);
    return new Response(null, { status: 204 });
  } });
  assert.equal(delivered, true);
  await assert.rejects(notifyAvailabilityFailure(report, { url: "http://example.invalid" }), /HTTPS/);
});

test("normal responses avoid contacting the webhook", async () => {
  const report = await checkAvailability("live", fakeHost());
  assert.equal(await notifyAvailabilityFailure(report, { fetcher: () => { throw new Error("unexpected network call"); } }), false);
});
