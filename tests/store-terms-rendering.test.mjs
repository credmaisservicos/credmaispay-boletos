import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";
import { readSource } from "./_source.mjs";

const { renderStoreTerms, STORE_TERMS_VARIABLES } = loadTs("src/lib/contracts/store-terms.ts");
const directory = new URL("../docs/contratos/lojas/", import.meta.url);

test("store terms reject a missing, unknown, or unresolved variable", () => {
  assert.throws(() => renderStoreTerms("{{loja.razao_social}}", {}), /loja\.razao_social/);
  assert.throws(() => renderStoreTerms("{{loja.inexistente}}", { "loja.inexistente": "Text" }), /loja\.inexistente/);
  assert.throws(() => renderStoreTerms("{{loja.razao_social}}", { "loja.razao_social": "{{outro}}" }), /loja\.razao_social/);
  assert.throws(() => renderStoreTerms("{{loja.razao_social", {}), /Variável/);
});

test("display, evidence, and PDF can use the same rendered text", () => {
  const template = "Loja: {{loja.razao_social}}\nVigência: {{documento.vigencia}}";
  const { body, sha256 } = renderStoreTerms(template, { "loja.razao_social": "Ótica QA", "documento.vigencia": "10/12/2026" });
  assert.equal(body, "Loja: Ótica QA\nVigência: 10/12/2026");
  assert.equal(sha256, renderStoreTerms(template, { "documento.vigencia": "10/12/2026", "loja.razao_social": "Ótica QA" }).sha256);
  assert.match(sha256, /^[0-9a-f]{64}$/);
  assert.notEqual(sha256, renderStoreTerms(template, { "loja.razao_social": "Outra ótica", "documento.vigencia": "10/12/2026" }).sha256);
});

test("the 13 store documents use registered variables and no fixed commercial values", () => {
  const files = readdirSync(directory).filter(file => file.endsWith(".md"));
  assert.equal(files.length, 13);
  const values = Object.fromEntries(STORE_TERMS_VARIABLES.map(name => [name, "Valor QA"]));
  for (const file of files.filter(file => file !== "00-README.md")) {
    const template = readSource(new URL(file, directory));
    assert.match(template, /Versão 1\.0/);
    assert.match(template, /\{\{documento.vigencia\}\}/);
    assert.doesNotThrow(() => renderStoreTerms(template, values), file);
    const text = template.replace(/\{\{[^{}]+\}\}/g, "");
    assert.doesNotMatch(text, /(?:R\$\s*\d|\d+(?:[.,]\d+)?\s*(?:%|dias?\b|horas?\b|mes(?:es)?\b|anos?\b))/i, file);
  }
});
