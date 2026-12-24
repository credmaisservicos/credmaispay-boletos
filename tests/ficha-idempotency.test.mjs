import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { loadTs } from "./_ts-module.mjs";
import * as cnpj from "../src/lib/validation/cnpj.ts";
import * as birthDate from "../src/lib/validation/customer-birth-date.ts";

const token = Buffer.from(Array.from({ length: 32 }, (_, i) => i + 1)).toString("base64url");
const buyerCompany = loadTs("src/lib/billing/buyer-company.ts", { "@/lib/validation/cnpj": cnpj });
const body = (submission_token, overrides = {}) => ({
  submission_token, full_name: "Cliente QA", cpf: "529.982.247-25", phone: "11988887777", consent: true, ...overrides,
});

function setup({ originResult = "ok", destinationResult = "ok", challengeError = null, submissionError = null } = {}) {
  const rpcCalls = [];
  const saved = new Map();
  const fingerprints = new Map();
  const messages = [];
  let loseFirstReply = true;
  const admin = { rpc: async (name, args) => {
    rpcCalls.push({ name, args });
    if (name === "submit_pre_application") {
      if (submissionError) return { data: { error: submissionError }, error: null };
      const key = args.p_token_hash;
      const fingerprint = JSON.stringify(args.p_data);
      if (fingerprints.has(key) && fingerprints.get(key) !== fingerprint) return { data: { error: "submission_conflict" }, error: null };
      fingerprints.set(key, fingerprint);
      if (!saved.has(key)) saved.set(key, { id: "pre-application-1", store_name: "Ótica QA" });
      if (loseFirstReply) { loseFirstReply = false; return { data: null, error: { message: "response lost after commit" } }; }
      return { data: saved.get(key), error: null };
    }
    return { data: null, error: null };
  } };
  const api = loadTs("src/app/api/ficha/[slug]/route.ts", {
    "next/server": { NextResponse: { json: (value, init) => Response.json(value, init) } },
    "zod": zod,
    "@/lib/validation/customer-birth-date": birthDate,
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => admin },
    "@/lib/public-origin": { publicOrigin: () => "https://loja.example.test" },
    "@/lib/customer/request-origin": {
      checkCustomerRequestOrigin: async () => originResult,
      checkFichaConfirmationPhone: async () => destinationResult,
    },
    "@/lib/security/turnstile": { turnstileFailure: async (_token, action) => {
      assert.equal(action, "ficha");
      return challengeError ? Response.json({ error: challengeError }, { status: 400 }) : null;
    } },
    "@/lib/messages/welcome": { sendCustomerMessage: async message => { messages.push(message); return {}; } },
    "@/lib/ui/money": { parseMoneyCents: () => 0 },
    "@/lib/http/bounded-body": { BodyTooLargeError: class extends Error {}, readBoundedJson: request => request.json() },
    "@/lib/billing/buyer-company": buyerCompany,
  });
  const post = data => api.POST(new Request("https://loja.example.test/api/ficha/otica-qa", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(data) }), { params: Promise.resolve({ slug: "otica-qa" }) });
  return { post, rpcCalls, messages };
}

import { createRequire } from "node:module";
import { readSource } from "./_source.mjs";
const require = createRequire(import.meta.url);
const zod = require("zod");

test("public ficha reports an invalid birth date before calling the database", async () => {
  const s = setup();
  for (const birth_date of ["2001-02-29", "0000-01-01"]) {
    const response = await s.post(body(token, { birth_date }));
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { error: "invalid", fields: ["birth_date"] });
  }
  assert.equal(s.rpcCalls.length, 0);
});

test("public ficha points to the postal code when the database refuses a new submission", async () => {
  const s = setup({ submissionError: "invalid_postal_code" });
  const response = await s.post(body(token, { postal_code: "12345" }));
  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), { error: "invalid", fields: ["postal_code"] });
  assert.equal(s.rpcCalls.length, 1);
  assert.equal(s.rpcCalls[0].args.p_data.postal_code, "12345");
  assert.equal(s.messages.length, 0);
});

test("retrying a public ficha with the same browser token recovers the same upload link", async () => {
  const s = setup();
  const existingPayload = body(token, { birth_date: "1899-12-31" });
  const first = await s.post(existingPayload);
  assert.equal(first.status, 503);
  const retried = await s.post(existingPayload);
  assert.equal(retried.status, 200);
  const result = await retried.json();
  assert.equal(result.upload_url, `https://loja.example.test/enviar/${token}`);
  assert.equal(s.rpcCalls.filter(call => call.name === "submit_pre_application").length, 2);
  assert.equal(s.rpcCalls[0].args.p_token_hash, createHash("sha256").update(token).digest("hex"));
  assert.equal(s.rpcCalls[1].args.p_token_hash, s.rpcCalls[0].args.p_token_hash);
  assert.equal(s.rpcCalls[1].args.p_data.birth_date, "1899-12-31");
});

test("public ficha stops before submission when its IP limit is reached", async () => {
  const s = setup({ originResult: "too_many" });
  assert.equal((await s.post(body(token))).status, 429);
  assert.equal(s.rpcCalls.length, 0);
  assert.equal(s.messages.length, 0);
});

test("public ficha stops before writing or notifying when Turnstile rejects the challenge", async () => {
  const s = setup({ challengeError: "challenge_required" });
  assert.equal((await s.post(body(token))).status, 400);
  assert.deepEqual(s.rpcCalls, []);
  assert.deepEqual(s.messages, []);
});

test("a rate-limited destination still receives the submitted ficha link in the browser", async () => {
  const s = setup({ destinationResult: "too_many" });
  const input = body(token, { full_name: "Cliente de teste" });
  assert.equal((await s.post(input)).status, 503);
  const retried = await s.post(input);
  assert.equal(retried.status, 200);
  assert.equal((await retried.json()).upload_url, `https://loja.example.test/enviar/${token}`);
  assert.equal(s.messages.length, 0);
});

test("the idempotency key is bounded to a 32-byte upload token", async () => {
  const s = setup();
  const response = await s.post(body("short"));
  assert.equal(response.status, 400);
  assert.equal(s.rpcCalls.length, 0);
});

test("a changed public ficha payload conflicts before extras, referrals, or messages run", async () => {
  const s = setup();
  const initial = body(token, { full_name: "Maria da Silva", preferred_visit: "Manhã", source: "QR", referral: "ABCDEFGH" });
  assert.equal((await s.post(initial)).status, 503);
  const changed = await s.post({ ...initial, preferred_visit: "Tarde" });
  assert.equal(changed.status, 409);
  assert.equal((await changed.json()).error, "submission_conflict");
  assert.equal(s.rpcCalls.filter(call => call.name === "set_pre_application_extras").length, 0);
  assert.equal(s.rpcCalls.filter(call => call.name === "record_referral").length, 0);
  assert.equal(s.messages.length, 0);
});

test("the public QA message guard contains no control character and skips QA names", async () => {
  const source = readSource(new URL("../src/app/api/ficha/[slug]/route.ts", import.meta.url));
  assert.ok(!source.includes("\u0008"), "the QA word boundary must not contain U+0008");
  assert.match(source, /if \(!\/\\bQA\$\/\.test\(data\.full_name\) && await checkFichaConfirmationPhone/);
  const s = setup();
  assert.equal((await s.post(body(token))).status, 503);
  assert.equal((await s.post(body(token))).status, 200);
  assert.equal(s.messages.length, 0);
});

test("the public ficha tells the customer to confirm an existing ficha after a payload conflict", () => {
  const form = readSource(new URL("../src/app/ficha/[slug]/self-service-form.tsx", import.meta.url));
  assert.match(form, /submission_conflict:[^\n]*(fale com a loja|loja antes)/i);
});

test("public retries fingerprint normalized identity, contact, and address fields", async () => {
  const s = setup();
  const first = body(token, { full_name: "Maria da Silva", cpf: "529.982.247-25", phone: "(11) 98888-7777", email: "MARIA@EXAMPLE.COM", postal_code: "01234-567", source: "Instagram", referral: "abcd2345" });
  assert.equal((await s.post(first)).status, 503);
  const retry = await s.post({ ...first, cpf: "52998224725", phone: "11988887777", email: "maria@example.com", postal_code: "01234567", source: "INSTAGRAM", referral: "ABCD2345" });
  assert.equal(retry.status, 200);
  assert.deepEqual(s.rpcCalls[0].args.p_data, s.rpcCalls[1].args.p_data);
});

test("public company ficha binds normalized legal entity data to the representative and the idempotent token", async () => {
  const s = setup();
  const company = { buyer_type: "company", buyer_cnpj: "12.ABC.345/01de-35", buyer_legal_name: "  Oficina QA LTDA  ", buyer_address: "Rua A, 10,   São Paulo" };
  assert.equal((await s.post(body(token, company))).status, 503);
  assert.deepEqual(s.rpcCalls[0].args.p_data.buyer_company, { cnpj: "12ABC34501DE35", legal_name: "Oficina QA LTDA", address: "Rua A, 10, São Paulo" });
  assert.equal(s.rpcCalls[0].args.p_data.cpf, "52998224725");
  const retry = await s.post(body(token, { ...company, buyer_cnpj: "12ABC34501DE35", buyer_legal_name: "Oficina QA LTDA" }));
  assert.equal(retry.status, 200);
  assert.match((await retry.json()).upload_url, /\?empresa=1$/);
  assert.equal((await s.post(body(token, { ...company, buyer_legal_name: "Outra LTDA" }))).status, 409);
});

test("public company ficha rejects partial or invalid CNPJ data before the RPC", async () => {
  const s = setup();
  assert.equal((await s.post(body(token, { buyer_type: "company", buyer_cnpj: "123" }))).status, 400);
  assert.deepEqual(s.rpcCalls, []);
});

test("database submission serializes the token and returns the existing ficha before rate limits", () => {
  const sql = readFileSync(new URL("../supabase/migrations/202611210217_pre_application_payload_fingerprint.sql", import.meta.url), "utf8");
  assert.match(sql, /pg_advisory_xact_lock\(hashtextextended\(p_token_hash, 0\)\)/i);
  assert.match(sql, /from public\.upload_sessions[\s\S]*where us\.token_hash = p_token_hash/i);
  assert.match(sql, /add column if not exists submission_fingerprint text/i);
  assert.match(sql, /extensions\.digest\(convert_to\(p_data::text, 'UTF8'\), 'sha256'\)/i);
  assert.match(sql, /v_existing_fingerprint is not null and v_existing_fingerprint is distinct from v_fingerprint[\s\S]*submission_conflict/i);
  assert.match(sql, /update public\.upload_sessions us set submission_fingerprint = v_fingerprint/i);
  assert.match(sql, /if v_expires_at <= now\(\) then return jsonb_build_object\('error', 'submission_expired'\)/i);
  assert.ok(sql.indexOf("pg_advisory_xact_lock") < sql.indexOf("private.insert_pre_application"));
});
