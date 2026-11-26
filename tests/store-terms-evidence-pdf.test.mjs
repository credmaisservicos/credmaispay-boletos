import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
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
