import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { z } from "zod";
import { loadTs } from "./_ts-module.mjs";

const { storeTermsEvidencePdf } = loadTs("src/lib/contracts/pdf.ts", { "@/lib/pdf": loadTs("src/lib/pdf.ts") });
const body = "Texto contratado QA", annex = "Condições comerciais QA";
const sha = value => createHash("sha256").update(value, "utf8").digest("hex");
const evidence = { document_version: "1.0", document_sha256: sha("base"), rendered_body: body, rendered_sha256: sha(body),
  commercial_annex: annex, commercial_annex_sha256: sha(annex), accepted_at: "2026-11-26T21:00:00Z", representative_name: "Responsável QA",
  representative_cpf_masked: "***.123.456-**", representative_role: "Representante legal", authority_declaration: "Declaração QA", ip: "192.0.2.10", aal: "aal2" };

test("the accepted evidence PDF verifies hashes and contains the two snapshots", () => {
  const pdf = storeTermsEvidencePdf(evidence);
  assert.ok(pdf);
  const text = Buffer.from(pdf.bytes).toString("latin1");
  assert.match(text, /^%PDF-1\.4/);
  assert.ok(text.includes(body));
  assert.ok(text.includes(annex));
  assert.equal(pdf.sha256, sha(pdf.bytes));
  assert.deepEqual(storeTermsEvidencePdf(evidence).bytes, pdf.bytes);
  assert.equal(storeTermsEvidencePdf({ ...evidence, commercial_annex: "Anexo alterado" }), null);
});

test("the worker saves one copy and reuses the signed attachment and e-mail idempotency key", async () => {
  const id = "756fdc46-b161-4503-ab22-a321a034c1d9";
  const calls = [], emails = [];
  const job = { acceptance_id: id, recipient: "signed@example.invalid", evidence,
    pdf_base64: null, pdf_sha256: null, may_email: true };
  const { deliverStoreTermsCopy } = loadTs("src/lib/contracts/store-terms-pdf-copy.ts", {
    zod: { z },
    "@/lib/contracts/pdf": { storeTermsEvidencePdf },
    "@/lib/messages/delivery": { sendDeliveryEmail: async message => { emails.push(message); return emails.length === 1 ? "unknown" : "accepted"; } },
    "@/lib/email/layout": { emailFromText: () => "<p>Sua cópia assinada</p>" },
  });
  const admin = { async rpc(name, args) {
    calls.push({ name, args });
    if (name === "claim_store_terms_pdf_copy") return { data: { ...job }, error: null };
    if (name === "save_store_terms_pdf_copy") {
      job.pdf_base64 = args.p_pdf_base64;
      job.pdf_sha256 = sha(Buffer.from(job.pdf_base64, "base64"));
      return { data: job.pdf_sha256, error: null };
    }
    return { data: true, error: null };
  } };
  assert.equal(await deliverStoreTermsCopy(admin), "unknown");
  assert.equal(await deliverStoreTermsCopy(admin), "accepted");
  assert.equal(calls.filter(call => call.name === "save_store_terms_pdf_copy").length, 1);
  assert.deepEqual(emails[0], emails[1]);
  assert.deepEqual(emails[0].to, [job.recipient]);
  assert.equal(sha(Buffer.from(emails[0].attachments[0].content, "base64")), job.pdf_sha256);
  job.pdf_base64 = Buffer.from("changed").toString("base64");
  assert.equal(await deliverStoreTermsCopy(admin), "failed");
  assert.equal(emails.length, 2);
});

test("the download serves only the original bytes and checks their stored hash", async () => {
  const id = "756fdc46-b161-4503-ab22-a321a034c1d9";
  const unit = "dfb3716c-3823-4be4-bfa2-42f5df2fe645";
  const pdf = storeTermsEvidencePdf(evidence);
  let data = { pdf_pending: true }, reads = 0;
  const getAccessContext = async () => ({
    membership: { active: true, role: "store_admin", store_id: unit },
    client: { async rpc() { reads++; return { data, error: null }; } },
  });
  const { GET } = loadTs("src/app/api/contratos-loja/[id]/route.ts", {
    zod: { z }, "@/lib/auth/access": { getAccessContext },
    "@/lib/contracts/pdf": { storeTermsEvidencePdf },
    "@/lib/contracts/store-terms-pdf-copy": loadTs("src/lib/contracts/store-terms-pdf-copy.ts", { zod: { z } }),
  });
  const download = store => GET(new Request(`https://app.test/api/contratos-loja/${id}?unidade=${store}`), { params: Promise.resolve({ id }) });
  assert.equal((await download("another-unit")).status, 404);
  assert.equal(reads, 0);
  assert.equal((await download(unit)).status, 503);
  data = { pdf_base64: Buffer.from(pdf.bytes).toString("base64"), pdf_sha256: pdf.sha256 };
  const response = await download(unit);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("X-Contract-PDF-SHA256"), pdf.sha256);
  assert.equal(response.headers.get("Cache-Control"), "private, no-store");
  assert.deepEqual(new Uint8Array(await response.arrayBuffer()), new Uint8Array(pdf.bytes));
  data.pdf_sha256 = "0".repeat(64);
  assert.equal((await download(unit)).status, 503);
});
