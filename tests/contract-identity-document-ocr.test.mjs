import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { z } from "zod";
import { loadTs } from "./_ts-module.mjs";

const id = "10000000-0000-4000-8000-000000000001";
const cpf = "12345678909";
const image = new Uint8Array([0xff, 0xd8, 0xff, 0x10]);
const sha = createHash("sha256").update(image).digest("hex");
const nativeResult = (value) => ({
  status: "completed",
  output: [{ type: "message", content: [{ type: "output_text" }] }],
  output_text: JSON.stringify(value),
});

function setup({ enabled = true, role = "analyst", reservation = { cpf, front_sha256: sha, back_sha256: sha }, bytes = image, provider = nativeResult({ cpf }) } = {}) {
  const calls = [];
  const capture = loadTs("src/lib/identity/capture.ts");
  const contract = loadTs("src/lib/identity/contract-capture.ts", { "@/lib/identity/capture": capture });
  const ocr = loadTs("src/lib/identity/contract-document-ocr.ts", {
    "@/lib/identity/capture": capture,
    "@/lib/identity/contract-capture": contract,
    zod: { z },
    "@/lib/ai/reasoning": loadTs("src/lib/ai/reasoning.ts"),
    openai: { default: class OpenAI {
      constructor(options) { calls.push({ sdk: options }); }
      responses = { create: async (request) => { calls.push({ request }); return provider; } };
    } },
  }, { CONTRACT_IDENTITY_OCR_ENABLED: enabled ? "1" : "0", CONTRACT_IDENTITY_OCR_MODEL: "gpt-synthetic", OPENAI_API_KEY: "synthetic-key" });
  const { readContractIdentityDocument } = loadTs("src/app/operador/identidade/actions.ts", {
    "next/navigation": { redirect(path) { throw new Error(path); } },
    "@/lib/auth/access": { requireRole: async (roles) => {
      assert.deepEqual(roles, ["operator"]);
      return { membership: { operator_role: role }, client: { rpc: async (name, args) => {
        calls.push({ name, args });
        return { data: reservation, error: null };
      } } };
    } },
    "@/lib/operator/permissions": { operatorCan: (given, ability) => given === "analyst" && ability === "credit" },
    "@/lib/identity/contract-capture": contract,
    "@/lib/identity/contract-document-ocr": ocr,
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => ({ storage: { from(bucket) { return {
      async download(path) { calls.push({ bucket, path }); return { data: new Blob([bytes]), error: null }; },
    }; } } }) },
  });
  const submit = () => { const data = new FormData(); data.set("id", id); return readContractIdentityDocument({ status: "idle" }, data); };
  return { submit, calls };
}

test("identity OCR sends only authenticated and hash-matched document pages and returns a signal without CPF", async () => {
  const s = setup();
  assert.deepEqual(await s.submit(), { status: "cpf_found" });
  assert.deepEqual(s.calls.slice(0, 3), [
    { name: "reserve_contract_identity_document_ocr", args: { p_id: id } },
    { bucket: "contract-identity", path: id + "/document" },
    { bucket: "contract-identity", path: id + "/document-back" },
  ]);
  const sdk = s.calls.find((x) => x.sdk).sdk;
  const request = s.calls.find((x) => x.request).request;
  assert.equal(sdk.baseURL, "https://api.openai.com/v1");
  assert.equal(sdk.maxRetries, 0);
  assert.equal(request.store, false);
  assert.equal(request.text.format.strict, true);
  assert.equal(request.input[0].content.filter((part) => part.type === "input_image").length, 2);
  assert.doesNotMatch(JSON.stringify(request), new RegExp(cpf));
});

test("identity OCR makes no provider call when disabled, forbidden, ineligible or bytes disagree", async () => {
  for (const options of [{ enabled: false }, { reservation: null }, { bytes: new Uint8Array([0xff, 0xd8, 0xff, 0x11]) }]) {
    const s = setup(options);
    assert.equal((await s.submit()).status, "unavailable");
    assert.equal(s.calls.some((entry) => entry.request), false);
  }
  const denied = setup({ role: "finance" });
  await assert.rejects(denied.submit(), { message: "/acesso-negado" });
  assert.deepEqual(denied.calls, []);
});

test("identity OCR does not treat another CPF, an unreadable CPF, or a refusal as identity confirmation", async () => {
  for (const [provider, expected] of [
    [nativeResult({ cpf: "11144477735" }), "cpf_differs"],
    [nativeResult({ cpf: null }), "cpf_unreadable"],
    [nativeResult({ cpf: "x12345678909" }), "unavailable"],
    [{ ...nativeResult({ cpf }), output: [{ type: "message", content: [{ type: "refusal" }] }] }, "unavailable"],
    [{ ...nativeResult({ cpf }), status: "incomplete" }, "unavailable"],
  ]) assert.deepEqual(await setup({ provider }).submit(), { status: expected });
});
