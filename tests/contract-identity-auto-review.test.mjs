import test from "node:test";
import assert from "node:assert/strict";
import { loadTs } from "./_ts-module.mjs";

const id = "10000000-0000-4000-8000-000000000001";
function setup({ input = { cpf: "19100000191", front_sha256: "a".repeat(64), back_sha256: null, has_back: false }, compare, cpf = "cpf_found", decision = "approved" } = {}) {
  const calls = [];
  const admin = {
    rpc: async (name, args) => { calls.push({ name, args }); return { data: name === "contract_identity_auto_input" ? input : decision, error: null }; },
    storage: { from: () => ({
      download: async (path) => { calls.push({ download: path }); return { data: new Blob([new Uint8Array([1, 2, 3])]), error: null }; },
      remove: async (paths) => { calls.push({ removed: paths }); return { error: null }; },
    }) },
  };
  const module = loadTs("src/lib/identity/contract-auto-review.ts", {
    "server-only": {},
    "@/lib/identity/contract-capture": { CONTRACT_IDENTITY_BUCKET: "contract-identity", CONTRACT_IDENTITY_ARTIFACTS: ["document", "document-back", "frame-0", "frame-1", "frame-2"] },
    "@/lib/identity/contract-document-ocr": { readDocumentCpf: async (_pages, expected) => { calls.push({ ocr: expected }); return { status: cpf }; } },
    "@/lib/vision/client": { visionCompare: async (_doc, frames) => { calls.push({ frames: frames.length }); return compare ?? { ok: true, value: {
      overall: "verified", match: { state: "compatible", cosine: 0.82 }, quality: { state: "ok" }, antispoof: { state: "no_signal" }, engine: "qa", ms: 1 } }; } },
  });
  return { run: () => module.autoReviewContractIdentity(admin, id), calls };
}

test("a matching capture is sent for approval and its images are removed", async () => {
  const s = setup();
  assert.equal(await s.run(), "approved");
  const record = s.calls.find((item) => item.name === "record_contract_identity_auto_review");
  assert.deepEqual(record.args, { p_id: id, p_face: "verified", p_spoof: "no_signal", p_cpf: "cpf_found",
    p_evidence: { match: "compatible", cosine: 0.82, quality: "ok", thresholds: null, engine: "qa" } });
  assert.ok(s.calls.some((item) => item.frames === 3) && s.calls.some((item) => item.ocr === "19100000191"));
  assert.equal(s.calls.find((item) => item.removed).removed.length, 5);
});

test("an unavailable vision worker is recorded as unavailable and keeps the images for the analyst", async () => {
  const s = setup({ compare: { ok: false, reason: "indisponivel" }, decision: "pending" });
  assert.equal(await s.run(), "pending");
  const record = s.calls.find((item) => item.name === "record_contract_identity_auto_review");
  assert.equal(record.args.p_face, "unavailable");
  assert.deepEqual(record.args.p_evidence, { vision: "indisponivel" });
  assert.ok(!s.calls.some((item) => item.removed));
});

test("a capture that is not eligible is skipped without reading any image", async () => {
  const s = setup({ input: null });
  assert.equal(await s.run(), "skipped");
  assert.ok(!s.calls.some((item) => item.download));
});
