import assert from "node:assert/strict";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";

const { missingContractFields, compareContractTemplate } = loadTs("src/lib/contracts/template.ts");

test("saving a customer contract requires actual CET and all financial disclosures", () => {
  const model = ["total_a_prazo", "parcelas", "vencimentos", "multa", "juros", "cet_anual", "credora", "documento_credora"]
    .map(name => `{{${name}}}`).join("\n");
  assert.deepEqual(missingContractFields(model), []);
  assert.deepEqual(missingContractFields(model.replace("{{cet_anual}}", "{{taxa_anual}}")), ["{{cet_anual}}"]);
  assert.deepEqual(missingContractFields(model.replace("{{parcelas}}", "{{total_parcelas}}")), ["{{parcelas}}"]);
});

test("the revision shows every modified line, without repeating the matching beginning and end", () => {
  assert.deepEqual(compareContractTemplate("A\r\noriginal\r\nC", "A\nnovo\nacréscimo\nC"), { before: "original", after: "novo\nacréscimo" });
  assert.deepEqual(compareContractTemplate("A\nB", "A\nB\nC"), { before: "", after: "C" });
  assert.equal(compareContractTemplate(" A\r\nB ", "A\nB"), null);
});
