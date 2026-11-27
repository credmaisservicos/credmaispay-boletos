import assert from "node:assert/strict";
import test from "node:test";
import { z } from "zod";
import { loadTs } from "./_ts-module.mjs";

const id = "20000000-0000-4000-9000-000000000001";
const roles = loadTs("src/lib/operator/function-roles.ts");
const formValues = fields => {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) form.set(key, value);
  return form;
};
const redirect = path => { throw new Error(path); };

test("restricted collection and support actions check their exact capability before RPC", async () => {
  let active = "auditor";
  const calls = [];
  const actions = loadTs("src/app/operador/funcoes/actions.ts", {
    zod: { z }, "next/navigation": { redirect }, "@/lib/operator/function-roles": roles,
    "@/lib/operator/context": { requireOperatorFunction: async expected => {
      if (expected !== active) throw new Error("role refused");
      return { client: { rpc: async (...args) => { calls.push(args); return { data: true }; } } };
    } },
  });
  const contact = formValues({ sale_id: id, installment_id: id, channel: "phone", outcome: "no_answer", promised_on: "", note: " Registro QA ", pagina: "2" });
  const support = formValues({ ticket_id: id, body: " Resposta QA " });
  await assert.rejects(actions.recordOperatorFunctionContact(contact), /role refused/);
  await assert.rejects(actions.replyOperatorFunctionSupport(support), /role refused/);
  assert.deepEqual(calls, []);
  active = "collection";
  await assert.rejects(actions.recordOperatorFunctionContact(contact), /pagina=2&salvo=1$/);
  active = "support";
  await assert.rejects(actions.replyOperatorFunctionSupport(support), /chamado=.*&salvo=1$/);
  assert.deepEqual(calls, [
    ["record_collection_contact", { p_sale_id: id, p_installment_id: id, p_channel: "phone", p_outcome: "no_answer", p_promised_on: null, p_note: "Registro QA" }],
    ["operator_function_reply_support", { p_ticket_id: id, p_body: "Resposta QA" }],
  ]);
});

test("audit file route signs an authorized opaque path after writing the read audit", async () => {
  const calls = [];
  let role = "support";
  let authorized = false;
  const { GET } = loadTs("src/app/api/operador/auditoria/documento/[id]/route.ts", {
    zod: { z }, "next/server": { NextResponse: { redirect: (url, options) => new Response(null, { status: options.status, headers: { ...options.headers, Location: url } }) } },
    "@/lib/auth/access": { getAccessContext: async () => ({ operatorFunction: role, client: { rpc: async (...args) => {
      calls.push(args);
      return authorized ? { data: "private/test.pdf" } : { error: { code: "42501" } };
    } } }) },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => {
      calls.push("admin");
      return { storage: { from: bucket => ({ createSignedUrl: async (path, ttl) => {
        calls.push([bucket, path, ttl]);
        return { data: { signedUrl: "https://storage.example.invalid/file" } };
      } }) } };
    } },
  });
  const request = new Request("https://app.example.invalid/audit");
  const params = { params: Promise.resolve({ id }) };
  assert.equal((await GET(request, params)).status, 403);
  assert.deepEqual(calls, []);
  role = "auditor";
  assert.equal((await GET(request, params)).status, 403);
  assert.equal(calls.length, 1);
  authorized = true;
  const response = await GET(request, params);
  assert.equal(response.status, 302);
  assert.equal(response.headers.get("Cache-Control"), "no-store, private");
  assert.deepEqual(calls.slice(1), [["authorize_operator_function_audit_document", { p_document_id: id }], "admin", ["application-documents", "private/test.pdf", 60]]);
});

test("assigning an isolated operator role requires administrator and fresh MFA before any invitation", async () => {
  const events = [];
  let admin = false;
  let recent = false;
  const { inviteOperatorFunction } = loadTs("src/app/operador/equipe/funcoes/actions.ts", {
    zod: { z }, "next/navigation": { redirect }, "@/lib/operator/function-roles": roles,
    "@/lib/operator/context": { requireOperatorPermission: async role => {
      assert.equal(role, "admin");
      if (!admin) throw new Error("not admin");
      return { client: { rpc: async (...args) => { events.push(args); return { data: true }; } } };
    } },
    "@/lib/auth/step-up": { requireFreshMfa: async () => {
      if (!recent) throw new Error("MFA required");
      events.push("MFA");
    } },
    "@/lib/auth/invite": { findOrInviteUser: async (_, email, panel) => { events.push([email, panel]); return { ok: true, userId: id }; } },
    "@/lib/preview/client": { isPreviewMode: async () => false },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => ({}) },
  });
  const form = formValues({ email: "AUDITOR@EXAMPLE.INVALID", funcao: "auditor" });
  await assert.rejects(inviteOperatorFunction(form), /not admin/);
  admin = true;
  await assert.rejects(inviteOperatorFunction(form), /MFA required/);
  assert.deepEqual(events, []);
  recent = true;
  await assert.rejects(inviteOperatorFunction(form), /salvo=1$/);
  assert.deepEqual(events, ["MFA", ["auditor@example.invalid", "operator"], ["set_operator_function_access", { p_user_id: id, p_function: "auditor", p_active: true }]]);
});
