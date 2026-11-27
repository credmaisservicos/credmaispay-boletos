import assert from "node:assert/strict";
import test from "node:test";
import { extractText, getDocumentProxy } from "unpdf";
import { loadTs } from "./_ts-module.mjs";

test("the store can download a one-page PDF matching the first-day guide", async () => {
  const guide = loadTs("src/lib/store/tutorial.ts");
  let membership = null;
  const { GET } = loadTs("src/app/loja/tutorial/primeiro-dia-pdf/route.ts", {
    "@/lib/auth/access": { getAccessContext: async () => ({ membership }) },
    "@/lib/pdf": loadTs("src/lib/pdf.ts"),
    "@/lib/store/tutorial": guide,
  });
  assert.equal((await GET()).status, 403);
  membership = { active: true, role: "operator", store_id: "qa-unit" };
  assert.equal((await GET()).status, 403);
  membership = { ...membership, role: "store_staff" };
  const response = await GET();
  assert.equal(response.headers.get("Content-Type"), "application/pdf");
  assert.match(response.headers.get("Content-Disposition"), /roteiro-primeiro-dia-credmaispay\.pdf/);
  const { totalPages, text } = await extractText(await getDocumentProxy(await response.arrayBuffer()), { mergePages: true });
  assert.equal(totalPages, 1);
  const content = text.replace(/\s+/g, " ");
  const firstDay = guide.findGuide("primeiro-dia");
  assert.ok(content.includes(firstDay.title));
  for (const step of firstDay.steps) assert.ok(content.includes(step), step);
  assert.match(content, /importe os clientes pelo modelo em Clientes/);
  assert.match(content, /Em Produtos, abra Importar.*planilha de catálogo ou um XML de NF-e/);
});
