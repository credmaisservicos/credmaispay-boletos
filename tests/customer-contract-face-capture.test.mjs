import test from "node:test";
import assert from "node:assert/strict";
import { loadTs } from "./_ts-module.mjs";

const saleId = "a0000000-0000-4000-8000-000000000001";
const token = "A".repeat(43);
const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0x01, 0x02]);

function setup({ state = "collect", goBackendURL, captureEnabled = true, fetchImpl } = {}) {
  const calls = [];
  const admin = {
    rpc: async (name, args) => {
      calls.push({ name, args });
      if (name === "customer_contract_face_capture_info") return { data: { state, application_id: "app-id", store_id: "store-id", document_id: "doc-id", document_path: "store-id/app-id/identity.jpg", document_mime: "image/jpeg" }, error: null };
      if (name === "submit_customer_contract_face_capture") return { data: "submitted", error: null };
      if (name === "record_customer_contract_face_result") return { data: review, error: null };
      assert.fail(`Unexpected RPC ${name}`);
    },
    from(table) {
      if (table === "audit_events") return { insert: async (event) => { calls.push({ audit: event }); return { error: null }; } };
      return {
        async download(path) { calls.push({ download: path }); return { data: new Blob([jpg]), error: null }; },
        async upload(path, body, options) { calls.push({ table, path, size: body.byteLength, options }); return { error: null }; },
        async remove(paths) { calls.push({ remove: paths }); return { error: null }; },
      };
    },
    storage: { from(table) { return admin.from(table); } },
  };
  const { POST, GET } = loadTs("src/app/api/cliente/aceite/identidade/route.ts", {
    fetch: fetchImpl,
    "next/server": { NextResponse: Response, after: (task) => calls.push({ after: task }) },
    "@/lib/customer/session": { customerToken: async () => token },
    "@/lib/customer/request-origin": { checkCustomerRequestOrigin: async () => "ok" },
    "@/lib/http/bounded-body": { readBoundedFormData: (request) => request.formData() },
    "@/lib/identity/capture": { CAPTURE_LIMITS: { maxFrameBytes: 2_500_000 }, captureImageMime: () => "image/jpeg", isCaptureImage: () => true },
    "@/lib/identity/contract-capture": { CONTRACT_IDENTITY_BUCKET: "contract-identity", contractIdentityCaptureEnabled: () => captureEnabled },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => admin },
    "@/lib/public-origin": { publicOrigin: () => "https://app.invalid" },
    "@/lib/identity/customer-contract-face-review": { reviewCustomerContractFace: async (_admin, id) => calls.push({ reviewed: id }) },
  }, { GO_BACKEND_INTERNAL_URL: goBackendURL });
  const submit = (consent = true, frameCount = 3) => {
    const form = new FormData();
    form.set("sale_id", saleId);
    form.set("consent", consent ? "yes" : "no");
    for (let i = 0; i < frameCount; i++) form.append("frame", new Blob([jpg], { type: "image/jpeg" }), `frame-${i}.jpg`);
    return POST(new Request("https://app.invalid/api/cliente/aceite/identidade", {
      method: "POST", headers: { Origin: "https://app.invalid" }, body: form,
    }));
  };
  const get = () => GET(new Request(`https://app.invalid/api/cliente/aceite/identidade?sale_id=${saleId}`));
  return { calls, submit, GET: get };
}

test("face-only acceptance reuses the ficha document and responds before facial analysis finishes", async () => {
  const s = setup();
  const response = await s.submit();
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true, state: "pending_review" });
  assert.ok(s.calls.some((call) => call.download === "store-id/app-id/identity.jpg"));
  assert.equal(s.calls.filter((call) => call.table === "contract-identity").length, 4);
  assert.ok(s.calls.some((call) => call.audit?.event_type === "document.identity_compare"));
  const rpc = s.calls.find((call) => call.name === "submit_customer_contract_face_capture");
  assert.equal(rpc.args.p_consent, true);
  assert.equal(rpc.args.p_frame_sha256.length, 3);
  assert.equal(typeof s.calls.find((call) => call.after)?.after, "function");
});

test("facial capture requires consent and exactly three frames before reading the stored document", async () => {
  for (const [consent, count] of [[false, 3], [true, 2]]) {
    const s = setup();
    const response = await s.submit(consent, count);
    assert.equal(response.status, 400);
    assert.ok(!s.calls.some((call) => call.download || call.table === "contract-identity"));
  }
});

test("identity status uses Go when configured and keeps the response private", async () => {
  const calls = [];
  const s = setup({ goBackendURL: "http://go.internal:8080", fetchImpl: async (url, options) => {
    calls.push({ url: String(url), options });
    return Response.json({ state: "expired" });
  } });
  const response = await s.GET();
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { state: "expired" });
  assert.equal(response.headers.get("cache-control"), "no-store, private");
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /sale_id=a0000000-0000-4000-8000-000000000001/);
  assert.equal(calls[0].options.headers.authorization, `Bearer ${token}`);
  assert.equal(s.calls.some((call) => call.name === "customer_contract_face_capture_info"), false);
});

test("identity status preserves the feature switch and Next fallback", async () => {
  const disabled = setup({ goBackendURL: "http://go.internal:8080", captureEnabled: false, fetchImpl: async () => Response.json({ state: "collect" }) });
  const disabledResponse = await disabled.GET();
  assert.equal(disabledResponse.status, 503);
  assert.deepEqual(await disabledResponse.json(), { error: "unavailable" });
  const notRequired = setup({ goBackendURL: "http://go.internal:8080", captureEnabled: false, fetchImpl: async () => Response.json({ state: "not_required" }) });
  const allowed = await notRequired.GET();
  assert.equal(allowed.status, 200);
  assert.deepEqual(await allowed.json(), { state: "not_required" });
  const fallback = setup({ state: "collect" });
  const response = await fallback.GET();
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { state: "collect" });
  assert.equal(fallback.calls.filter((call) => call.name === "customer_contract_face_capture_info").length, 1);
});

test("identity status falls back to Next after a Go server error", async () => {
  const s = setup({ goBackendURL: "http://go.internal:8080", fetchImpl: async () => new Response("backend unavailable", { status: 503 }) });
  const response = await s.GET();
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { state: "collect" });
  assert.equal(s.calls.filter((call) => call.name === "customer_contract_face_capture_info").length, 1);
});

test("identity status falls back to Next when the Go URL is invalid", async () => {
  const s = setup({ goBackendURL: "ftp://go.internal:8080", fetchImpl: async () => { assert.fail("invalid Go URL must not be fetched"); } });
  const response = await s.GET();
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { state: "collect" });
  assert.equal(s.calls.filter((call) => call.name === "customer_contract_face_capture_info").length, 1);
});

test("identity capture POST stays on the Next implementation when Go is configured", async () => {
  const s = setup({ goBackendURL: "http://go.internal:8080" });
  const response = await s.submit();
  assert.equal(response.status, 200);
  assert.ok(s.calls.some((call) => call.name === "submit_customer_contract_face_capture"));
});

test("background facial review stores an inconclusive result for the human review queue", async () => {
  const calls = [];
  const admin = {
    storage: { from: () => ({ download: async (path) => ({ data: new Blob([jpg]), error: null }) }) },
    rpc: async (name, args) => { calls.push({ name, args }); return { error: null }; },
  };
  const { reviewCustomerContractFace } = loadTs("src/lib/identity/customer-contract-face-review.ts", {
    "server-only": {},
    "@/lib/logger": { logger: { warn: () => {} } },
    "@/lib/identity/contract-capture": { CONTRACT_IDENTITY_BUCKET: "contract-identity" },
    "@/lib/vision/client": { visionCompare: async () => ({ ok: true, value: {
      overall: "inconclusive", match: { state: "inconclusive", cosine: null }, quality: { state: "ok" },
      antispoof: { state: "inconclusive" }, engine: "test", ms: 1,
    } }) },
  });
  await reviewCustomerContractFace(admin, "capture-id");
  assert.equal(calls[0].name, "record_customer_contract_face_result");
  assert.equal(calls[0].args.p_face, "inconclusive");
  assert.equal(calls[0].args.p_spoof, "inconclusive");
});
