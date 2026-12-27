import assert from "node:assert/strict";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";

function customerAttachmentRequest() {
  const form = new FormData();
  form.set("request_id", "123e4567-e89b-12d3-a456-426614174000");
  form.set("file", new File(["%PDF-test"], "document.pdf", { type: "application/pdf" }));
  return new Request("https://cliente.example.test/api/cliente/anexo", { method: "POST", body: form });
}

test("customer attachment uses Go when configured and forwards the session and multipart body", async () => {
  const calls = [];
  const { POST } = loadTs("src/app/api/cliente/anexo/route.ts", {
    "next/server": { NextResponse: { redirect: (url, status) => Response.redirect(url, status) } },
    "@/lib/public-origin": { publicOrigin: () => "https://cliente.example.test" },
    "@/lib/customer/session": { customerToken: async () => "a".repeat(43) },
    "@/lib/customer/attachment": { attachCustomerFile: async () => { assert.fail("Next fallback must not run while Go is configured"); } },
    "@/lib/http/bounded-body": { BodyTooLargeError: class extends Error {}, readBoundedBody: async (request, max) => { assert.equal(max, 10 * 1024 * 1024 + 64 * 1024); return new Uint8Array(await request.arrayBuffer()); } },
    fetch: async (url, init) => {
      const forwarded = await new Request(String(url), {
        method: init.method,
        headers: init.headers,
        body: init.body,
      }).formData();
      calls.push({ url: String(url), init });
      assert.equal(forwarded.get("request_id"), "123e4567-e89b-12d3-a456-426614174000");
      assert.equal(forwarded.get("file").name, "document.pdf");
      assert.equal(await forwarded.get("file").text(), "%PDF-test");
      return new Response(null, { status: 303, headers: { Location: "/cliente/atendimento?anexo=1" } });
    },
  }, { GO_BACKEND_INTERNAL_URL: "http://go.internal:8080" });
  const response = await POST(customerAttachmentRequest());
  assert.equal(response.status, 303);
  assert.equal(response.headers.get("location"), "/cliente/atendimento?anexo=1");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "http://go.internal:8080/api/cliente/anexo");
  assert.equal(calls[0].init.headers.authorization, `Bearer ${"a".repeat(43)}`);
  assert.match(calls[0].init.headers["content-type"], /^multipart\/form-data; boundary=/);
});

test("customer attachment does not replay an upload in Next after an ambiguous Go transport failure", async () => {
  let fallbackCalled = false;
  const { POST } = loadTs("src/app/api/cliente/anexo/route.ts", {
    "next/server": { NextResponse: { redirect: (url, status) => Response.redirect(url, status) } },
    "@/lib/public-origin": { publicOrigin: () => "https://cliente.example.test" },
    "@/lib/customer/session": { customerToken: async () => "a".repeat(43) },
    "@/lib/customer/attachment": { attachCustomerFile: async () => { fallbackCalled = true; return "1"; } },
    "@/lib/http/bounded-body": { BodyTooLargeError: class extends Error {}, readBoundedBody: async (request) => new Uint8Array(await request.arrayBuffer()) },
    fetch: async () => { throw new Error("upstream response was lost"); },
  }, { GO_BACKEND_INTERNAL_URL: "http://go.internal:8080" });
  const response = await POST(customerAttachmentRequest());
  assert.equal(response.status, 303);
  assert.equal(response.headers.get("location"), "/cliente/atendimento?anexo=erro");
  assert.equal(fallbackCalled, false);
});

test("customer attachment keeps the Next implementation when Go is not configured", async () => {
  let called = false;
  const { POST } = loadTs("src/app/api/cliente/anexo/route.ts", {
    "next/server": { NextResponse: { redirect: (url, status) => Response.redirect(url, status) } },
    "@/lib/public-origin": { publicOrigin: () => "https://cliente.example.test" },
    "@/lib/customer/session": { customerToken: async () => "a".repeat(43) },
    "@/lib/customer/attachment": { attachCustomerFile: async (_token, requestId, file) => { called = true; assert.equal(requestId, "123e4567-e89b-12d3-a456-426614174000"); assert.equal(file.name, "document.pdf"); return "1"; } },
    "@/lib/http/bounded-body": { BodyTooLargeError: class extends Error {}, readBoundedBody: async (request) => new Uint8Array(await request.arrayBuffer()) },
  }, {});
  const response = await POST(customerAttachmentRequest());
  assert.equal(response.status, 303);
  assert.equal(response.headers.get("location"), "/cliente/atendimento?anexo=1");
  assert.equal(called, true);
});
