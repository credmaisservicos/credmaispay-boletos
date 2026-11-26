import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";

const terms = loadTs("src/lib/contracts/store-terms.ts");
const publication = loadTs("src/lib/contracts/store-terms-publication.ts", { "./store-terms": terms });

test("the publication package includes every signed template and replaces the draft version", () => {
  const sources = Object.fromEntries(Object.entries(publication.STORE_TERMS_FILES).map(([kind, filename]) => [kind,
    readFileSync(new URL(`../docs/contratos/lojas/${filename}`, import.meta.url), "utf8"),
  ]));
  const documents = publication.prepareStoreTermsPackage(sources, "2.1");
  assert.equal(documents.length, 12);
  assert.equal(documents[0].kind, "credenciamento");
  assert.match(documents[0].body, /Versão 2\.1 · Vigência \{\{documento\.vigencia\}\}/);
  assert.throws(() => publication.prepareStoreTermsPackage({ ...sources, b2b: "# Termo\n\nR$ 150" }, "2.1"));
  assert.throws(() => publication.prepareStoreTermsPackage({ ...sources, b2b: sources.b2b + "\n{{empresa.inexistente}}" }, "2.1"));
});
