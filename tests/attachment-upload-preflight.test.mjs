import assert from "node:assert/strict";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";

test("customer attachment checks request ownership and limits before storage", async () => {
  const id = "00000000-0000-4000-8000-000000000001";
  for (const [decision, flag] of [["not_found", "erro"], ["too_many", "limite"]]) {
    const calls = [];
    const { attachCustomerFile } = loadTs("src/lib/customer/attachment.ts", {
      "@/lib/attachment-file.mjs": { MAX_ATTACHMENT_BYTES: 1024, sniffAttachment: () => ({ mime: "application/pdf", ext: "pdf" }) },
      "@/lib/supabase/admin": { createSupabaseAdminClient: () => ({
        async rpc(name, args) { calls.push([name, args]); return { data: decision }; },
        storage: { from() { assert.fail("invalid attachments must not reach storage"); } },
      }) },
    });
    assert.equal(await attachCustomerFile("test-session", id, new File(["%PDF"], "document.pdf")), flag);
    assert.deepEqual(calls, [["register_customer_attachment_version", {
      p_token: "test-session", p_request_id: id, p_previous_id: null, p_object_path: null, p_mime: null, p_size: null,
    }]]);
  }
});

test("the QR route rejects the 21st upload before reading the body or accessing storage", async () => {
  const { POST } = loadTs("src/app/api/enviar/[token]/route.ts", {
    "next/server": { NextResponse: Response },
    "@supabase/supabase-js": { createClient: () => ({ rpc: async () => ({ data: { session_id: "session", files: Array.from({ length: 20 }, () => ({})) } }) }) },
    "@/lib/supabase/env": { getPublicSupabaseConfig: () => ({ url: "https://example.invalid", publishableKey: "test" }) },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => ({ storage: { from() { assert.fail("full session must not reach storage"); } } }) },
    "@/lib/http/bounded-body": { readBoundedFormData() { assert.fail("full session must not read the upload"); } },
  });
  const response = await POST(new Request("https://example.invalid/enviar"), { params: Promise.resolve({ token: "a".repeat(43) }) });
  assert.equal(response.status, 409);
  assert.deepEqual(await response.json(), { error: "too_many" });
});
