import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";
import * as fieldReceipt from "../src/lib/security/field-receipt.mjs";
import * as birthDate from "../src/lib/validation/customer-birth-date.ts";
import { readSource } from "./_source.mjs";

const token = "A".repeat(43);
const formData = (overrides = {}) => {
  const data = new FormData();
  for (const [key, value] of Object.entries({
    store: "qa-store", full_name: "Cliente QA", cpf: "529.982.247-25", birth_date: "1899-12-31", phone: "11999999999", email: "Maria@Example.com",
    postal_code: "01234-567", consent: "yes", monthly_income: "", amount: "", submission_token: token, ...overrides,
  })) data.set(key, value);
  return data;
};

test("street ficha retries reuse the same upload token and recover the committed response", async () => {
  const calls = [];
  let attempts = 0;
  const redirects = [], cookies = [];
  const action = loadTs("src/app/actions/field.ts", {
    "next/cache": { revalidatePath() {} },
    "next/headers": { cookies: async () => ({ set: (...args) => cookies.push(args) }) },
    "@/lib/security/field-receipt.mjs": fieldReceipt,
    "next/navigation": { redirect(path) { redirects.push(path); throw new Error("redirect"); } },
    "zod": await import("zod"),
    "@/lib/validation/customer-birth-date": birthDate,
    "@/lib/auth/access": { getAccessContext: async () => ({ user: { id: "123e4567-e89b-42d3-a456-426614174111" }, membership: { active: true, role: "field_agent" }, client: { rpc: async (_name, args) => {
      calls.push(args);
      attempts++;
      if (attempts === 1) throw new Error("response lost after commit");
      return { data: { id: "123e4567-e89b-12d3-a456-426614174000", store_name: "Ótica QA" }, error: null };
    } } }) },
    "@/lib/auth/invite": {},
    "@/lib/billing/buyer-company": {
      buyerCompanyFieldsFromForm: () => ({}), parseBuyerCompany: () => ({ ok: true, value: null }),
    },
    "@/lib/messages/welcome": { sendCustomerMessage: async () => ({}) },
    "@/lib/operator/permissions": {},
    "@/lib/supabase/admin": {},
    "@/lib/ui/money": { parseMoneyCents: () => Number.NaN },
  });

  const agent = "123e4567-e89b-42d3-a456-426614174111";
  const dateError = await action.submitQueuedFieldForm(agent, formData({ birth_date: "2001-02-29" }));
  assert.equal(dateError.error, "birth_date");
  assert.equal(dateError.values.birth_date, "2001-02-29");
  assert.equal(calls.length, 0);

  const first = await action.submitFieldForm({}, formData());
  assert.equal(first.error, "envio");
  try { await action.submitFieldForm(first, formData({ cpf: "52998224725", email: "MARIA@example.com", postal_code: "01234567" })); } catch (error) { assert.equal(error.message, "redirect"); }

  const expectedHash = createHash("sha256").update(token).digest("hex");
  assert.equal(calls.length, 2);
  assert.equal(calls[0].p_token_hash, expectedHash);
  assert.equal(calls[1].p_token_hash, expectedHash);
  assert.equal(calls[0].p_data.birth_date, "1899-12-31");
  assert.deepEqual(calls[0].p_data, calls[1].p_data);
  assert.deepEqual(redirects, ["/rua/nova?referencia=123e4567-e89b-12d3-a456-426614174000"]);
  assert.equal(cookies.length, 1);
  const [{ name, value, ...flags }] = cookies[0];
  const reference = "123e4567-e89b-12d3-a456-426614174000";
  assert.equal(name, fieldReceipt.fieldReceiptName(reference));
  assert.equal(flags.httpOnly, true);
  assert.equal(flags.sameSite, "strict");
  assert.equal(flags.path, "/rua/nova");
  assert.equal(fieldReceipt.readFieldReceipt(value, agent, reference), token);
  assert.deepEqual(await action.submitQueuedFieldForm("123e4567-e89b-42d3-a456-426614174222", formData()), { error: "sessao" });
  assert.equal(calls.length, 2);
  assert.deepEqual(await action.submitQueuedFieldForm(agent, formData()), { receipt: reference });
  assert.deepEqual(calls[2], calls[0]);
});

test("street ficha form keeps the submission token in session storage across retries", () => {
  const form = readSource(new URL("../src/app/rua/nova/field-form.tsx", import.meta.url));
  assert.match(form, /name="submission_token"/);
  assert.match(form, /sessionStorage\.getItem/);
  assert.match(form, /sessionStorage\.setItem/);
  assert.match(form, /sessionStorage\.removeItem/);
  assert.match(readSource(new URL("../src/app/rua/nova/page.tsx", import.meta.url)), /ClearFieldSubmissionToken agentId=\{user\.id\} token=\{token\}/);
});

test("field ficha database RPC serializes retries and binds an existing token to its agent and store", () => {
  const sql = readFileSync(new URL("../supabase/migrations/202611210217_pre_application_payload_fingerprint.sql", import.meta.url), "utf8");
  assert.match(sql, /pg_advisory_xact_lock\(hashtextextended\(p_token_hash, 0\)\)/i);
  assert.match(sql, /select pa\.id, pa\.store_id, us\.created_by, us\.expires_at, us\.submission_fingerprint\s+into v_existing_id, v_existing_store, v_existing_agent, v_expires_at, v_existing_fingerprint[\s\S]*v_existing_agent is distinct from v_agent/i);
  assert.match(sql, /v_existing_store is distinct from v_store\.id/i);
  assert.match(sql, /v_existing_fingerprint is not null and v_existing_fingerprint is distinct from v_fingerprint[\s\S]*submission_conflict/i);
  assert.match(sql, /extensions\.digest\(convert_to\(p_data::text, 'UTF8'\), 'sha256'\)/i);
  assert.match(sql, /update public\.upload_sessions us set submission_fingerprint = v_fingerprint/i);
  assert.match(sql, /v_result := private\.insert_pre_application\(p_slug, p_data, p_token_hash, v_agent\)/i);
});

test("street ficha keeps retry error handling without setting React state inside effects", () => {
  const form = readSource(new URL("../src/app/rua/nova/field-form.tsx", import.meta.url));
  assert.match(form, /TERMINAL_SUBMISSION = new Set\(\["submission_expired", "submission_conflict", "submission_token"\]\)/);
  assert.match(form, /TERMINAL_SUBMISSION\.has\(state\.error\)/);
  assert.match(form, /TERMINAL_SUBMISSION\.has\(errorCode\)[\s\S]*?Conferir fichas enviadas em nova aba[\s\S]*?Usar novo identificador/);
  assert.doesNotMatch(form, /setSubmissionToken/);
});
