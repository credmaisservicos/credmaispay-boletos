import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import ts from "typescript";
import * as storePermissions from "../src/lib/store/permissions.ts";

const require = createRequire(import.meta.url);
const applicationId = "11111111-1111-4111-8111-111111111111";
const storeId = "22222222-2222-4222-8222-222222222222";
function documents() {
  return ["identity", "address", "payslip", ...Array(3).fill("bank_statement")].map((document_type, index) => ({
    document_type, file_name: `${index}.jpg`, mime_type: "image/jpeg", file_size_bytes: 100,
    object_path: `${storeId}/sessions/photo-${index}.jpg`,
    statement_month: index >= 3 ? `2026-0${index}-01` : null,
  }));
}
function setup({ status = "draft", applicationError = null, knownError = null, missing = false, copyError = null, rpcError = null, refreshedStatus = "draft", company = null, permissions = {} } = {}) {
  const events = [];
  let applicationReads = 0;
  const client = {
    from(table) {
      events.push(table);
      const result = table === "applications"
        ? { data: status === null ? null : { id: applicationId, status: applicationReads++ ? refreshedStatus : status, buyer_company: company }, error: applicationError }
        : { data: missing ? [] : documents().map(({ object_path }) => ({ object_path })), error: knownError };
      const query = { select: () => query, eq: () => query, in: () => query, maybeSingle: () => Promise.resolve(result), then: (resolve, reject) => Promise.resolve(result).then(resolve, reject) };
      return query;
    },
    async rpc(name, args) { events.push({ rpc: name, args }); return { error: rpcError }; },
  };
  const overrides = {
    "zod": require("zod"),
    "next/cache": { revalidatePath: path => events.push(path) },
    "next/navigation": {},
    "next/server": { after: () => events.push("after") },
    "@/lib/auth/access": { getAccessContext: async () => ({ client, membership: { active: true, role: "store_staff", store_id: storeId, staff_profile: "vendedor", staff_permissions: permissions } }) },
    "@/lib/store/permissions": storePermissions,
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => { events.push("admin"); return { storage: { from: () => ({ copy: async () => { events.push("copy"); return { error: copyError }; } }) } }; } },
    "@/lib/billing/payment-terms": { PAYMENT_FREQUENCIES: ["monthly", "weekly", "fortnightly"] },
    "@/lib/validation/cpf": { validCpf: () => true },
  };
  const source = readFileSync(new URL("../src/app/actions/applications.ts", import.meta.url), "utf8");
  const output = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
  const module = { exports: {} };
  new Function("require", "module", "exports", output)(name => overrides[name] ?? {}, module, module.exports);
  return { submit: docs => module.exports.submitDraftApplication(applicationId, docs), events };
}

test("successful retry does not depend on phone photos still being available", async () => {
  const { submit, events } = setup({ status: "submitted", missing: true });
  assert.deepEqual(await submit(documents()), { ok: true });
  assert.deepEqual(events, ["applications"]);
});
for (const status of [null, "approved", "rejected"]) test(`unavailable target ${status} never copies phone photos`, async () => {
  const { submit, events } = setup({ status });
  assert.equal((await submit(documents())).ok, false);
  assert.deepEqual(events, ["applications"]);
});
test("application read failure asks for a retry without touching photos", async () => {
  const { submit, events } = setup({ applicationError: { message: "offline" } });
  const result = await submit(documents());
  assert.equal(result.ok, false);
  assert.match(result.message, /tente novamente/i);
  assert.deepEqual(events, ["applications"]);
});
test("staff without submission permissions cannot copy phone photos", async () => {
  const { submit, events } = setup({ permissions: { propostas_criar: false, propostas_complementar: false } });
  const result = await submit(documents());
  assert.equal(result.ok, false);
  assert.match(result.message, /seu perfil/i);
  assert.deepEqual(events, ["applications"]);
});
test("incomplete document groups are rejected before copying", async () => {
  const { submit, events } = setup();
  assert.equal((await submit(documents().slice(0, 1))).ok, false);
  assert.deepEqual(events, ["applications"]);
});
test("identity larger than the vision worker limit is rejected before storage or submission", async () => {
  const docs = documents();
  docs[0].file_size_bytes = 15 * 1024 * 1024 + 1;
  const { submit, events } = setup();
  const result = await submit(docs);
  assert.equal(result.ok, false);
  assert.match(result.message, /15 MiB/);
  assert.deepEqual(events, ["applications"]);
});
test("identity at 15 MiB and other documents at 20 MiB remain accepted", async () => {
  const docs = documents();
  docs[0].file_size_bytes = 15 * 1024 * 1024;
  docs[1].file_size_bytes = 20 * 1024 * 1024;
  const { submit } = setup();
  assert.deepEqual(await submit(docs), { ok: true });
});
test("phone metadata outage preserves photos and offers retry", async () => {
  const { submit, events } = setup({ knownError: { message: "offline" }, missing: true });
  const result = await submit(documents());
  assert.equal(result.ok, false);
  assert.match(result.message, /tente novamente/i);
  assert.doesNotMatch(result.message, /tire de novo/i);
  assert.deepEqual(events, ["applications", "upload_session_files"]);
});
test("valid first submission copies photos after validation and submits owned paths", async () => {
  const docs = documents();
  const { submit, events } = setup();
  assert.deepEqual(await submit(docs), { ok: true });
  assert.deepEqual(events.slice(0, 3), ["applications", "upload_session_files", "admin"]);
  assert.equal(events.filter(event => event === "copy").length, 6);
  const call = events.find(event => event.rpc);
  assert.equal(call.rpc, "submit_application");
  assert.equal(call.args.p_application_id, applicationId);
  assert.ok(call.args.p_documents.every(doc => doc.object_path.startsWith(`${storeId}/${applicationId}/`)));
  assert.ok(docs.every(doc => doc.object_path.includes("/sessions/")));
});
test("company first submission requires proof of powers of representation in place of a payslip", async () => {
  const company = { cnpj: "12ABC34501DE35", legal_name: "Compradora QA", address: "Rua A, 10" };
  const withoutProof = setup({ company });
  assert.match((await withoutProof.submit(documents())).message, /poderes do representante/);
  assert.deepEqual(withoutProof.events, ["applications"]);

  const withProof = setup({ company });
  const docs = documents().map(document => document.document_type === "payslip" ? { ...document, document_type: "other_income" } : document);
  assert.deepEqual(await withProof.submit(docs), { ok: true });
  assert.equal(withProof.events.find(event => event.rpc).args.p_documents[2].document_type, "other_income");
});
test("RPC response failure still recognizes a completed submission", async () => {
  const { submit } = setup({ rpcError: { message: "timeout" }, refreshedStatus: "submitted" });
  assert.deepEqual(await submit(documents()), { ok: true });
});
test("foreign document paths never reach database or admin storage", async () => {
  const { submit, events } = setup();
  const docs = documents();
  docs[0].object_path = `other-store/sessions/photo.jpg`;
  assert.equal((await submit(docs)).ok, false);
  assert.deepEqual(events, []);
});
