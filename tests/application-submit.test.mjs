import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import ts from "typescript";
import * as storePermissions from "../src/lib/store/permissions.ts";
import { addDays } from "../src/lib/ui/dates.ts";
import * as birthDate from "../src/lib/validation/customer-birth-date.ts";
import { readFileSync } from "node:fs";
import { readSource } from "./_source.mjs";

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
function setup({ status = "draft", applicationError = null, knownError = null, missing = false, copyError = null, rpcError = null, refreshedStatus = "draft", company = null, permissions = {}, proposedDue, completedSaleId } = {}) {
  const events = [];
  let applicationReads = 0;
  const client = {
    from(table) {
      events.push(table);
      const result = table === "applications"
        ? { data: status === null ? null : { id: applicationId, status: applicationReads++ ? refreshedStatus : status, buyer_company: company, proposed_first_due_on: proposedDue }, error: applicationError }
        : { data: missing ? [] : documents().map(({ object_path }) => ({ object_path })), error: knownError };
      const query = { select: () => query, eq: () => query, in: (_column, values) => { result.data = result.data.filter((item) => values.includes(item.object_path)); return query; }, maybeSingle: () => Promise.resolve(result), then: (resolve, reject) => Promise.resolve(result).then(resolve, reject) };
      return query;
    },
    async rpc(name, args) { events.push({ rpc: name, args }); return { error: rpcError, data: completedSaleId }; },
  };
  const overrides = {
    "zod": require("zod"),
    "next/cache": { revalidatePath: path => events.push(path) },
    "next/navigation": { redirect: href => { throw new Error(href); } },
    "next/server": { after: () => events.push("after") },
    "@/lib/auth/access": { getAccessContext: async () => ({ client, membership: { active: true, role: "store_staff", store_id: storeId, staff_profile: "vendedor", staff_permissions: permissions } }) },
    "@/lib/store/permissions": storePermissions,
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => { events.push("admin"); return { storage: { from: () => ({ copy: async () => { events.push("copy"); return { error: copyError }; } }) } }; } },
    "@/lib/billing/payment-terms": { PAYMENT_FREQUENCIES: ["monthly", "weekly", "fortnightly"] },
    "@/lib/validation/cpf": { validCpf: () => true },
    "@/lib/validation/customer-birth-date": birthDate,
    "@/lib/ui/dates": { addDays },
    "@/lib/ui/labels": { todayInBrazil: () => "2026-11-26" },
    "@/lib/store/application-list-return": { applicationListQuery: () => "", applicationReturnParam: () => "" },
    "./ux-wave": { shareSaleLinks: async (_state, form) => { events.push(Object.fromEntries(form)); return {}; } },
  };
  const source = readFileSync(new URL("../src/app/actions/applications.ts", import.meta.url), "utf8"); // raw: compiled
  const output = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
  const module = { exports: {} };
  new Function("require", "module", "exports", output)(name => overrides[name] ?? {}, module, module.exports);
  return { submit: docs => module.exports.submitDraftApplication(applicationId, docs), complete: module.exports.completeSale, events };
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
test("one PDF covering three statement months is stored once", async () => {
  const docs = documents();
  const statement = { ...docs[3], mime_type: "application/pdf", additional_statement_months: ["2026-04-01", "2026-05-01"] };
  const { submit, events } = setup();
  assert.deepEqual(await submit([...docs.slice(0, 3), statement]), { ok: true });
  assert.equal(events.filter(event => event === "copy").length, 4);
  assert.deepEqual(events.find(event => event.rpc).args.p_documents[3].additional_statement_months, ["2026-04-01", "2026-05-01"]);
});
test("overlapping months and grouped images are rejected before storage", async () => {
  const docs = documents();
  for (const statement of [
    { ...docs[3], mime_type: "application/pdf", additional_statement_months: ["2026-03-01", "2026-05-01"] },
    { ...docs[3], additional_statement_months: ["2026-04-01", "2026-05-01"] },
  ]) {
    const { submit, events } = setup();
    assert.equal((await submit([...docs.slice(0, 3), statement])).ok, false);
    assert.deepEqual(events, ["applications"]);
  }
});

test("sale confirmation uses the recorded date and opens the link directly", async () => {
  const saleId = "33333333-3333-4333-8333-333333333333";
  const { complete, events } = setup({ status: "approved", proposedDue: "2026-12-10", completedSaleId: saleId });
  const form = new FormData();
  form.set("application_id", applicationId);
  form.set("first_due_on", "2026-12-20");
  await assert.rejects(complete(form), /venda=1#contrato/);
  assert.deepEqual(events.find(event => event.rpc === "complete_sale").args, { p_application_id: applicationId, p_first_due_on: "2026-12-10" });
  // The link goes out at once: WhatsApp first and, when it was not delivered, e-mail.
  assert.deepEqual(events.filter(event => event.sale_id), [{ sale_id: saleId, send: "whatsapp" }, { sale_id: saleId, send: "email" }]);
});

test("a past proposal date needs a valid replacement before the sale can be confirmed", async () => {
  const { complete, events } = setup({ status: "approved", proposedDue: "2026-11-25" });
  const form = new FormData();
  form.set("application_id", applicationId);
  await assert.rejects(complete(form), /erro=vencimento/);
  assert.deepEqual(events, ["applications"]);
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
test("a pending store contract explains how to unblock new submissions", async () => {
  const { submit, events } = setup({ rpcError: { code: "55000", message: "store terms acceptance required" } });
  const result = await submit(documents());
  assert.equal(result.ok, false);
  assert.match(result.message, /contrato vigente/);
  assert.equal(events.includes("after"), false);
});
test("foreign document paths never reach database or admin storage", async () => {
  const { submit, events } = setup();
  const docs = documents();
  docs[0].object_path = `other-store/sessions/photo.jpg`;
  assert.equal((await submit(docs)).ok, false);
  assert.deepEqual(events, []);
});
