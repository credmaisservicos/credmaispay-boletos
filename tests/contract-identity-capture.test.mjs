import test from "node:test";
import assert from "node:assert/strict";
import { loadTs } from "./_ts-module.mjs";

const capture = loadTs("src/lib/identity/capture.ts");
const contractCapture = loadTs("src/lib/identity/contract-capture.ts", { "@/lib/identity/capture": capture });
const token = "A".repeat(43);
const sha = "a".repeat(64);
const bytes = (number) => new Uint8Array([0xff, 0xd8, 0xff, number]);

function setup({ state = "collect", outcome = "submitted", enabled = true, ocrEnabled = false } = {}) {
  const calls = [];
  const admin = {
    rpc: async (name, args) => {
      calls.push({ name, args });
      return { data: name === "contract_identity_portal_state" ? state : outcome, error: null };
    },
    storage: { from: (bucket) => ({
      async upload(path, body, options) { calls.push({ bucket, path, body, options }); return { error: null }; },
      async remove(paths) { calls.push({ removed: paths }); return { error: null }; },
    }) },
  };
  const nextResponse = { json: (body, init) => Object.assign(Response.json(body, init), { cookies: { set: (...args) => { calls.push({ cookie: args }); } } }) };
  const { POST } = loadTs("src/app/api/identidade/contrato/[token]/route.ts", {
    "next/server": { NextResponse: nextResponse, after: (task) => { calls.push("after"); task(); } },
    "@/lib/identity/contract-auto-review": { autoReviewContractIdentity: async (_admin, id) => { calls.push({ autoReview: id }); return "pending"; } },
    "@/lib/identity/capture": capture,
    "@/lib/identity/contract-capture": { ...contractCapture, contractIdentityCaptureEnabled: () => enabled },
    "@/lib/identity/contract-document-ocr": { contractDocumentOcrEnabled: () => ocrEnabled },
    "@/lib/http/bounded-body": { readBoundedFormData: (request) => { calls.push("body"); return request.formData(); } },
    "@/lib/customer/request-origin": { checkCustomerRequestOrigin: async () => "ok" },
    "@/lib/public-origin": { publicOrigin: () => "https://app.invalid" },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => admin },
  });
  const submit = ({ consent = true, ocrConsent = false, document = bytes(4) } = {}) => {
    const form = new FormData();
    form.set("document_type", "rg");
    form.set("body_sha256", sha);
    form.set("consent", consent ? "yes" : "no");
    if (ocrConsent) form.set("document_ocr_consent", "yes");
    form.set("identity_challenge", "B".repeat(43));
    form.set("document", new Blob([document]), "front.jpg");
    for (const number of [1, 2, 3]) form.append("frame", new Blob([bytes(number)]), "selfie.jpg");
    return POST(new Request("https://app.invalid/api/identidade/contrato/" + token, { method: "POST", headers: { Origin: "https://app.invalid" }, body: form }), { params: Promise.resolve({ token }) });
  };
  return { submit, calls };
}

test("pilot disabled or invalid portal link stops before reading any identity image", async () => {
  for (const s of [setup({ enabled: false }), setup({ state: "closed" })]) {
    assert.equal((await s.submit()).ok, false);
    assert.ok(!s.calls.includes("body"));
  }
});

test("document OCR consent is optional and applies only with the configured pilot", async () => {
  // 3: automatic face comparison only; 4: also the assisted CPF reading (the only one eligible for automatic approval).
  for (const [ocrEnabled, ocrConsent, expected] of [[false, true, 3], [true, false, 3], [true, true, 4]]) {
    const s = setup({ ocrEnabled });
    assert.equal((await s.submit({ ocrConsent })).status, 200);
    assert.equal(s.calls.find((item) => item.name === "submit_contract_identity_capture").args.p_consent_version, expected);
  }
});

test("capture hashes uploaded images and uses a server-issued browser challenge", async () => {
  const s = setup();
  const response = await s.submit();
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true });
  assert.ok(s.calls.includes("after") && s.calls.some((item) => item.autoReview), "the automatic check is scheduled after the response");
  const uploads = s.calls.filter((item) => item.bucket);
  const { args } = s.calls.find((item) => item.name === "submit_contract_identity_capture");
  const { cookie } = s.calls.find((item) => item.cookie);
  assert.equal(uploads.length, 4);
  assert.ok(uploads.every((item) => item.bucket === "contract-identity" && item.options.upsert === false));
  assert.equal(args.p_document_sha256, uploads[0].options.metadata.sha256);
  assert.deepEqual(args.p_frame_sha256, uploads.slice(1).map((item) => item.options.metadata.sha256));
  assert.equal(args.p_identity_challenge, cookie[1]);
  assert.notEqual(args.p_identity_challenge, "B".repeat(43));
  assert.equal(cookie[2].httpOnly, true);
});

test("capture with missing consent or a non-image never writes files", async () => {
  for (const input of [{ consent: false }, { document: new TextEncoder().encode("not an image") }]) {
    const s = setup();
    assert.equal((await s.submit(input)).status, 400);
    assert.ok(!s.calls.some((item) => item.bucket || item.name === "submit_contract_identity_capture"));
  }
});

test("version changed while uploading removes all staged artifacts", async () => {
  const s = setup({ outcome: "text_changed" });
  assert.equal((await s.submit()).status, 409);
  assert.deepEqual(s.calls.find((item) => item.removed).removed, s.calls.filter((item) => item.bucket).map((item) => item.path));
});
