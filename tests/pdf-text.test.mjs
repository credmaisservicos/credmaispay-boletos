import assert from "node:assert/strict";
import test from "node:test";
import { nativePdfPages } from "../src/lib/ai/pdf-text.ts";

/** Minimal one-page PDF; the xref is rebuilt by the parser, so offsets are not needed. */
const pdf = (lines) => {
  const stream = `BT /F1 11 Tf 40 760 Td 14 TL ${lines.map((line) => `(${line}) Tj T*`).join(" ")} ET`;
  return Buffer.from(`%PDF-1.4
1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj
2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj
3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj
4 0 obj<</Length ${stream.length}>>stream
${stream}
endstream endobj
5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj
trailer<</Root 1 0 R/Size 6>>
%%EOF`);
};

test("PDF com texto devolve o texto por página, sem passar por OCR nem por imagem", async () => {
  const lines = Array.from({ length: 12 }, (_, i) => `05/08/2026 PIX ENVIADO JOAO SILVA ${i} 1.234,56 D`);
  const pages = await nativePdfPages(pdf(lines));
  assert.ok(pages && pages.length === 1);
  assert.match(pages[0], /PIX ENVIADO JOAO SILVA 3/);
});

test("PDF sem camada de texto (escaneado) cai para a leitura por imagem", async () => {
  assert.equal(await nativePdfPages(pdf([])), null);
});

test("arquivo que não é PDF não quebra a leitura", async () => {
  assert.equal(await nativePdfPages(Buffer.from("not a pdf")), null);
});
