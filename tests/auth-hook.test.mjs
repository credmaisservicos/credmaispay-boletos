import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import ts from "typescript";
const require = createRequire(import.meta.url);
const source = readFileSync(new URL("../src/lib/security/auth-hook.ts", import.meta.url), "utf8");
const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
const module = { exports: {} };
new Function("require", "module", "exports", js)((name) => name === "server-only" ? {} : require(name), module, module.exports);
const { validAuthHookSignature } = module.exports;

const key = Buffer.from("segredo-de-teste-do-hook-32-bytes!").toString("base64");
const secret = `v1,whsec_${key}`, body = '{"user":{"id":"u"},"sms":{"otp":"123456"}}', now = 1_800_000_000_000;
const sign = (id, timestamp, payload) => `v1,${createHmac("sha256", Buffer.from(key, "base64")).update(`${id}.${timestamp}.${payload}`).digest("base64")}`;
const headers = (values) => new Headers(values);

test("auth hook accepts a Standard Webhooks signature from Supabase Auth", () => {
  const ts = String(now / 1000);
  assert.equal(validAuthHookSignature(secret, headers({ "webhook-id": "msg_1", "webhook-timestamp": ts, "webhook-signature": `v1,invalid ${sign("msg_1", ts, body)}` }), body, now), true);
});
test("auth hook refuses a changed body, an old timestamp, a missing secret or header", () => {
  const ts = String(now / 1000), good = sign("msg_1", ts, body);
  assert.equal(validAuthHookSignature(secret, headers({ "webhook-id": "msg_1", "webhook-timestamp": ts, "webhook-signature": good }), body.replace("123456", "000000"), now), false);
  const old = String(now / 1000 - 600);
  assert.equal(validAuthHookSignature(secret, headers({ "webhook-id": "msg_1", "webhook-timestamp": old, "webhook-signature": sign("msg_1", old, body) }), body, now), false);
  assert.equal(validAuthHookSignature(undefined, headers({ "webhook-id": "msg_1", "webhook-timestamp": ts, "webhook-signature": good }), body, now), false);
  assert.equal(validAuthHookSignature(secret, headers({ "webhook-timestamp": ts, "webhook-signature": good }), body, now), false);
});
