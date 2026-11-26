import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import pino from "pino";
import { loadTs } from "./_ts-module.mjs";

test("sensitive public pages suppress both caching and referrers", async () => {
  const config = loadTs("next.config.ts").default;
  const rules = await config.headers();
  for (const source of ["/c/:token*", "/pagar/:token*", "/ficha/:slug*", "/cliente/link"]) {
    const sent = new Map(rules.find(rule => rule.source === source)?.headers.map(({ key, value }) => [key, value]));
    assert.match(sent.get("Cache-Control"), /no-store/);
    assert.equal(sent.get("Referrer-Policy"), "no-referrer");
    assert.match(sent.get("X-Robots-Tag"), /noindex/);
  }
});

test("production requests get host-only HSTS and keep frame protection", async () => {
  const { default: config } = loadTs("next.config.ts", {}, { NODE_ENV: "production" });
  const site = (await config.headers()).find(rule => rule.source === "/:path*");
  assert.deepEqual(site.headers.find(header => header.key === "Strict-Transport-Security"), {
    key: "Strict-Transport-Security", value: "max-age=31536000",
  });
  assert.equal(site.headers.find(header => header.key === "Content-Security-Policy").value, "frame-ancestors 'none'");
});

test("logging redacts nested document, email, phone, token and diagnostics", () => {
  let log;
  const { logger } = loadTs("src/lib/logger.ts", { pino: { default: options => pino(options, { write(value) { log = JSON.parse(value); } }) } });
  logger.info({ person: { cpf: "document", email: "address", phone: "number", event: "received" },
    request: { params: { cpf: "document", token: "link" } }, err: { details: { response: "private" } } });
  assert.deepEqual(log.person, { cpf: "[REDACTED]", email: "[REDACTED]", phone: "[REDACTED]", event: "received" });
  assert.deepEqual(log.request.params, { cpf: "[REDACTED]", token: "[REDACTED]" });
  assert.equal(log.err.details.response, "[REDACTED]");
});

test("demo links require their own signing key", () => {
  const time = Date.parse("2026-11-26T12:00:00Z");
  const disabled = loadTs("src/lib/preview/demo-link.ts", {}, { SUPABASE_SECRET_KEY: "synthetic-only" });
  const enabled = loadTs("src/lib/preview/demo-link.ts", {}, { DEMO_LINK_SECRET: "separate-synthetic-key" });
  assert.equal(disabled.createDemoToken(1, time), null);
  const token = enabled.createDemoToken(1, time);
  assert.equal(enabled.demoTokenSecondsLeft(token, time), 86400);
  assert.equal(disabled.demoTokenSecondsLeft(token, time), 0);
});

test("the public signup sends the generic response when the database refuses a duplicate", () => {
  const action = readFileSync(new URL("../src/app/actions/store-signup.ts", import.meta.url), "utf8");
  const start = action.indexOf("p_ip_hash: ipHash");
  const stop = action.indexOf("const DB_MESSAGES", start);
  const publicSignup = action.slice(start, stop);
  assert.doesNotMatch(publicSignup, /already submitted|cadastro com este CNPJ\/CPF/);
  assert.equal((publicSignup.match(/: publicSignupFailure/g) ?? []).length, 2);
});
