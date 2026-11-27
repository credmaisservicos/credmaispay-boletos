import assert from "node:assert/strict";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";

const id = "20000000-0000-4000-9000-000000000001";
const filePath = "synthetic/credit.pdf";
const params = { params: Promise.resolve({ id }) };
const req = new Request("https://app.example.invalid/document");
const permission = loadTs("src/lib/operator/permissions.ts");

function routes(membership, auditError = null) {
  const calls = [];
  const client = {
    from: table => {
      calls.push(table);
      const query = { select: () => query, eq: () => query, maybeSingle: async () => ({ data: {
        id, object_path: filePath, document_type: "bank_statement", application_id: "application", store_id: "unit",
      } }) };
      return query;
    },
    rpc: async (name, args) => { calls.push([name, args]); return { error: auditError }; },
  };
  const mocks = {
    "@/lib/auth/access": { getAccessContext: async () => ({ membership, user: { id: "user" }, client }) },
    "@/lib/operator/permissions": permission,
    "@/lib/store/permissions": loadTs("src/lib/store/permissions.ts"),
    "@/lib/http/bounded-body": { readBoundedFormData: async () => { throw new Error("unexpected body read"); } },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => {
      calls.push("admin");
      return {
        from: table => ({ insert: async row => { calls.push([table, row.event_type]); return { error: auditError }; } }),
        storage: { from: bucket => ({ createSignedUrl: async (path, ttl) => {
          calls.push([bucket, path, ttl]);
          return { data: { signedUrl: "https://storage.example.invalid/file" } };
        } }) },
      };
    } },
    "next/server": { NextResponse: { redirect: (url, options) => new Response(null, { status: options.status, headers: { ...options.headers, Location: url } }) } },
  };
  return {
    calls,
    document: loadTs("src/app/api/documentos/[id]/route.ts", mocks).GET,
    attachment: loadTs("src/app/api/solicitacoes/anexo/[id]/route.ts", mocks).GET,
    upload: loadTs("src/app/api/solicitacoes/anexo/route.ts", mocks).POST,
  };
}

test("finance cannot open or upload credit files before any file lookup or privileged access", async () => {
  const s = routes({ active: true, role: "operator", operator_role: "finance" });
  assert.equal((await s.document(req, params)).status, 403);
  assert.equal((await s.attachment(req, params)).status, 403);
  assert.equal((await s.upload(req)).status, 403);
  assert.deepEqual(s.calls, []);
});

test("credit and store reads retain per-session lookup, audit and short signatures", async () => {
  for (const membership of [{ active: true, role: "operator", operator_role: "analyst" }, { active: true, role: "store_admin" }]) {
    const s = routes(membership);
    const document = await s.document(req, params);
    assert.equal(document.status, 302);
    assert.equal(document.headers.get("Cache-Control"), "no-store, private");
    assert.deepEqual(s.calls.slice(0, 4), ["application_documents", ["audit_document_access", { p_document_id: id }], "admin", ["application-documents", filePath, 60]]);
    assert.equal((await s.attachment(req, params)).status, 302);
    assert.deepEqual(s.calls.slice(4), ["application_message_attachments", "admin", ["audit_events", "application_chat_attachment.accessed"], ["application-chat", filePath, 60]]);
  }
});

test("an audit failure prevents delivery of either credit file", async () => {
  const s = routes({ active: true, role: "operator", operator_role: "analyst" }, { code: "XX000" });
  assert.equal((await s.document(req, params)).status, 503);
  assert.equal((await s.attachment(req, params)).status, 503);
  assert.equal(s.calls.some(call => Array.isArray(call) && ["application-documents", "application-chat"].includes(call[0])), false);
});
