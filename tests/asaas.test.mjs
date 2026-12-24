import { readSource } from "./_source.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import ts from "typescript";
const require = createRequire(import.meta.url);
function load(env = {}, fetch = () => { throw Error("Unexpected network"); }, wait = async () => {}) {
  const source = readFileSync(new URL("../src/lib/bank/asaas-api.ts", import.meta.url), "utf8"); // raw: compiled
  const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
  const module = { exports: {} };
  const dependencies = {
    "server-only": {},
    "node:timers/promises": { setTimeout: wait },
    "@/lib/provider-observability": { fetchProvider: (_provider, ...args) => fetch(...args) },
  };
  new Function("require", "module", "exports", "process", js)(name => dependencies[name] ?? require(name), module, module.exports, { env });
  return module.exports;
}
const credentials = { ASAAS_ENABLED: "true", ASAAS_ENV: "production", ASAAS_API_KEY: "production-secret", ASAAS_WEBHOOK_TOKEN: "q".repeat(40) };
test("Asaas stays disabled without explicit activation and ignores all old bank credentials", () => {
  assert.equal(load({ ...credentials, ASAAS_ENABLED: "false", CREDMAISPAY_BANK_API_KEY: "old" }).getBankConfig(), null);
  assert.equal(load({ CREDMAISPAY_BANK_API_KEY: "old", CREDMAISPAY_BANK_ENV: "production" }).getBankConfig(), null);
});
test("Asaas environment selects only the official API host", () => {
  const api = load(credentials); assert.equal(api.getBankConfig().baseUrl, "https://api.asaas.com/v3");
  assert.equal(load({ ...credentials, ASAAS_ENV: "sandbox" }).getBankConfig().baseUrl, "https://api-sandbox.asaas.com/v3");
  assert.equal(load({ ...credentials, ASAAS_ENV: "invalid" }).getBankConfig(), null);
});
test("money rejects fractional cents and unsafe integer amounts", () => {
  const api = load(); assert.equal(api.centsToAmount(40791), "407.91"); assert.equal(api.amountToCents(407.91, "reais"), 40791);
  assert.ok(Number.isNaN(api.amountToCents("12.345", "reais"))); assert.throws(() => api.centsToAmount(1.5)); assert.throws(() => api.centsToAmount(Number.MAX_SAFE_INTEGER + 1));
});
test("Asaas authenticates with access_token and refuses redirects", async () => {
  let call;
  const api = load(credentials, async (url, options) => { call = { url, options }; return Response.json({ id: "pay_123", customer: "cus_123", billingType: "PIX", value: 407.91, status: "RECEIVED", externalReference: "reference" }); });
  const payment = await api.getPayment(api.getBankConfig(), "pay_123"); assert.equal(payment.value, 407.91);
  assert.equal(call.options.headers.access_token, "production-secret"); assert.equal(call.options.headers.Authorization, undefined); assert.equal(call.options.redirect, "error"); assert.ok(call.options.headers["User-Agent"]);
});
test("timeouts and malformed successful responses never mean a safe retry", async () => {
  for (const fetch of [async () => { throw Error("timeout secret"); }, async () => Response.json({ unexpected: true })]) {
    const api = load(credentials, fetch); await assert.rejects(api.getPayment(api.getBankConfig(), "pay_123"), error => error.ambiguous && !error.message.includes("secret"));
  }
});
test("Asaas retries a transient read once with backoff", async () => {
  for (const first of [() => { throw new Error("reset"); }, () => new Response(null, { status: 503 })]) {
    let calls = 0; const delays = [];
    const api = load(credentials, async () => ++calls === 1 ? first() : Response.json({ data: [] }), async (delay) => delays.push(delay));
    assert.deepEqual(await api.asaasRequest(api.getBankConfig(), "/payments"), { data: [] });
    assert.equal(calls, 2);
    assert.equal(delays.length, 1);
    assert.ok(delays[0] >= 250);
  }
});
test("Asaas waits for short 429 resets and defers long ones", async () => {
  for (const seconds of [1, 30]) {
    let calls = 0; const delays = [];
    const api = load(credentials, async () => ++calls === 1 ? new Response(null, { status: 429, headers: { "RateLimit-Reset": String(seconds) } }) : Response.json({ data: [] }), async (delay) => delays.push(delay));
    const request = api.asaasRequest(api.getBankConfig(), "/payments");
    if (seconds === 1) {
      await request;
      assert.equal(calls, 2);
      assert.ok(delays[0] >= 1000);
    } else {
      await assert.rejects(request, { status: 429 });
      assert.equal(calls, 1);
      assert.deepEqual(delays, []);
    }
  }
});
test("Asaas does not replay writes or definitive read errors", async () => {
  for (const [method, status] of [["POST", 500], ["DELETE", 429], ["GET", 403]]) {
    let calls = 0;
    const api = load(credentials, async () => { calls++; return new Response(null, { status }); });
    await assert.rejects(api.asaasRequest(api.getBankConfig(), "/payments", method), { status });
    assert.equal(calls, 1);
  }
});
test("webhook token is independent from the API key and compared exactly", () => {
  const api = load(); const secret = "q".repeat(40);
  assert.equal(api.verifyAsaasWebhook(new Headers({ "asaas-access-token": secret }), secret, "other"), true);
  assert.equal(api.verifyAsaasWebhook(new Headers({ "asaas-access-token": secret }), secret, secret), false);
  assert.equal(api.verifyAsaasWebhook(new Headers({ "asaas-access-token": "bad" }), secret, "other"), false);
});
