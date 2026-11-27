import assert from "node:assert/strict";
import test from "node:test";
import { getDocumentProxy, extractText } from "unpdf";
import { z } from "zod";
import { loadTs } from "./_ts-module.mjs";
import { storeDownloadHeaders } from "../src/lib/store/active-unit.mjs";

const payout = "00f532c9-e13b-4843-9a48-ad141c4cb87c";
const unit = "66eda57b-f7a8-4142-a77a-4dbebff928b0";
const pix = `E${"7".repeat(31)}`;
const valid = { payout_id: payout, amount_cents: 4500, batch_amount_cents: 12300, confirmed_at: "2026-11-26T10:00:00Z",
  store_name: "Loja Sintética QA", protocol: "CMP-QA", transfer_id: "transfer_qa", environment: "production", pix_end_to_end_id: pix };

function setup({ data = valid, allowed = true, error = null, requestedId = payout } = {}) {
  const calls = [];
  const { GET } = loadTs("src/app/loja/repasses/[id]/comprovante/route.ts", {
    zod: { z },
    "@/lib/auth/access": { getAccessContext: async () => ({
      membership: { role: "store_staff", active: true, store_id: unit },
      client: { rpc: async (name, args) => { calls.push([name, args]); return { data, error }; } },
    }) },
    "@/lib/store/permissions": { storeCan: () => allowed },
    "@/lib/pdf": loadTs("src/lib/pdf.ts"),
    "@/lib/ui/labels": { formatCents: cents => `R$ ${(cents / 100).toFixed(2).replace(".", ",")}`, formatDateTime: value => value },
  });
  const url = new URL(`https://loja.example.invalid/loja/repasses/${requestedId}/comprovante?unidade=${unit}`);
  return { calls, url, run: () => GET(new Request(url), { params: Promise.resolve({ id: requestedId }) }) };
}

test("the private PDF uses the original provider evidence, showing a batch and the individual payout separately", async () => {
  const app = setup();
  const result = await app.run();
  assert.equal(result.status, 200);
  assert.equal(result.headers.get("Content-Type"), "application/pdf");
  assert.equal(result.headers.get("Cache-Control"), "private, no-store");
  assert.equal(result.headers.get("Content-Disposition"), `attachment; filename="comprovante-${payout}.pdf"`);
  assert.equal(storeDownloadHeaders(app.url, {}).get("x-active-store"), unit);
  assert.deepEqual(app.calls, [["store_payout_receipt", { p_id: payout }]]);
  const pdf = await getDocumentProxy(new Uint8Array(await result.arrayBuffer()));
  assert.equal(pdf.numPages, 1);
  const { text } = await extractText(pdf, { mergePages: false });
  assert.match(text.join(" "), /Comprovante de antecipação/);
  assert.match(text.join(" "), /Valor da antecipação R\$ 45,00/);
  assert.match(text.join(" "), /Valor total da transferência agrupada R\$ 123,00/);
  assert.match(text.join(" "), /Transferência no Asaas transfer_qa/);
  assert.match(text.join(" "), new RegExp(pix));
  const page = await pdf.getPage(1);
  const layout = await page.getTextContent();
  for (const item of layout.items.filter(item => "transform" in item && item.str.trim())) {
    const [, , , , x, y] = item.transform;
    assert.ok(x >= page.view[0] && x + item.width <= page.view[2] && y >= page.view[1] && y + item.height <= page.view[3]);
  }
});

test("absent or foreign evidence returns no PDF and a legitimate older transfer never invents a Pix ID", async () => {
  const denied = setup({ allowed: false });
  assert.equal((await denied.run()).status, 403);
  assert.deepEqual(denied.calls, []);
  for (const data of [null, { ...valid, payout_id: unit }]) {
    const result = await setup({ data }).run();
    assert.equal(result.status, 404);
    assert.equal(result.headers.has("Content-Disposition"), false);
  }
  const document = await setup({ requestedId: payout.toUpperCase(), data: { ...valid, batch_amount_cents: null, pix_end_to_end_id: null, environment: "sandbox" } }).run();
  const { text } = await extractText(new Uint8Array(await document.arrayBuffer()), { mergePages: false });
  assert.match(text.join(" "), /AMBIENTE DE TESTES DO ASAAS/);
  assert.doesNotMatch(text.join(" "), /End-to-End|agrupada/);
});

test("the proof uses only a provider-supplied Pix identifier from a DONE response", () => {
  const { confirmedTransferEndToEnd } = loadTs("src/lib/bank/asaas.ts");
  assert.equal(confirmedTransferEndToEnd({ status: "DONE", endToEndIdentifier: pix }), pix);
  for (const transfer of [{ status: "PENDING", endToEndIdentifier: pix }, { status: "DONE", endToEndIdentifier: "invalid" }, { status: "DONE", id: pix }]) {
    assert.equal(confirmedTransferEndToEnd(transfer), null);
  }
});
