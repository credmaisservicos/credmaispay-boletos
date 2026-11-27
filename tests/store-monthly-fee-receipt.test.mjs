import * as format from "../src/lib/format.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { extractText } from "unpdf";
import { z } from "zod";
import { storeDownloadHeaders } from "../src/lib/store/active-unit.mjs";
import { loadTs } from "./_ts-module.mjs";

const fee = "00f532c9-e13b-4843-9a48-ad141c4cb87c";
const unit = "66eda57b-f7a8-4142-a77a-4dbebff928b0";
const record = { fee_id: fee, store_name: "Loja Sintética QA", amount_cents: 1209,
  reference_month: "2025-06-01", due_on: "2025-06-06", paid_on: "2025-06-05", paid_at: "2025-06-06T00:30:00Z",
  paid_method: "manual", note: "internal QA note", charge_id: "synthetic-fee-private" };

function setup({ data = record, allowed = true, error = null } = {}) {
  const calls = [];
  const { GET } = loadTs("src/app/loja/mensalidade/[id]/recibo/route.ts", {
    zod: { z },
    "@/lib/auth/access": { getAccessContext: async () => ({
      membership: { role: "store_staff", active: true, store_id: unit },
      client: { rpc: async (name, args) => { calls.push([name, args]); return { data, error }; } },
    }) },
    "@/lib/store/permissions": { storeCan: (_membership, capability) => capability === "mensalidade_ler" && allowed },
    "@/lib/pdf": loadTs("src/lib/pdf.ts"),
    "@/lib/ui/labels": loadTs("src/lib/ui/labels.ts", { "../format.ts": format }),
  });
  const url = new URL(`https://loja.example.invalid/loja/mensalidade/${fee}/recibo?unidade=${unit}`);
  return { calls, url, run: () => GET(new Request(url), { params: Promise.resolve({ id: fee }) }) };
}

test("a paid historical monthly fee produces a private PDF with the exact amount and date", async () => {
  const app = setup();
  assert.equal(storeDownloadHeaders(app.url, {}).get("x-active-store"), unit);
  const response = await app.run();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "private, no-store");
  assert.equal(response.headers.get("Content-Type"), "application/pdf");
  assert.equal(response.headers.get("Content-Disposition"), `attachment; filename="mensalidade-${fee}.pdf"`);
  assert.deepEqual(app.calls, [["store_monthly_fee_receipt", { p_fee_id: fee }]]);
  const pdf = await extractText(new Uint8Array(await response.arrayBuffer()), { mergePages: false });
  assert.equal(pdf.totalPages, 1);
  const receipt = pdf.text.join(" ");
  assert.match(receipt, /Recibo de mensalidade/);
  assert.match(receipt, /Valor recebido R\$\s*12,09/);
  assert.match(receipt, /Baixa manual referente a 5 de jun\. de 2025/);
  assert.doesNotMatch(receipt, /00:30|internal QA note|synthetic-fee-private/);
});

test("bank settlement can display the registered time, and missing scope or proof produces no document", async () => {
  const bank = await setup({ data: { ...record, paid_method: "bank" } }).run();
  const pdf = await extractText(new Uint8Array(await bank.arrayBuffer()), { mergePages: false });
  assert.match(pdf.text.join(" "), /Pagamento registrado em/);

  const denied = setup({ allowed: false });
  assert.equal((await denied.run()).status, 403);
  assert.deepEqual(denied.calls, []);
  for (const data of [null, { ...record, fee_id: unit }, { ...record, paid_at: null }]) {
    const response = await setup({ data }).run();
    assert.equal(response.status, 404);
    assert.equal(response.headers.has("Content-Disposition"), false);
  }
  const failedAudit = await setup({ error: { code: "XX000" } }).run();
  assert.equal(failedAudit.status, 503);
  assert.equal(failedAudit.headers.has("Content-Disposition"), false);
});
