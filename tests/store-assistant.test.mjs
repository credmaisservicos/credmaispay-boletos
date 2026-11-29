import { test } from "node:test";
import assert from "node:assert/strict";
import { redactPersonalData } from "../src/lib/ai/redact.mjs";

test("personal data typed in the assistant never leaves the server", () => {
  const text = redactPersonalData("Cliente 123.456.789-09 / 12345678909, loja 12.345.678/0001-90, fone (11) 98765-4321 e +55 11 3456-7890, maria@exemplo.com, conta 123456789012");
  assert.doesNotMatch(text, /\d{3}\.?\d{3}\.?\d{3}|\d{4}-\d{4}|@|\d{12}/);
  assert.match(text, /\[CPF removido\]/);
  assert.match(text, /\[CNPJ removido\]/);
  assert.match(text, /\[telefone removido\]/);
  assert.match(text, /\[e-mail removido\]/);
  assert.equal(redactPersonalData("Como faço uma solicitação de 12 parcelas de R$ 150,00?"), "Como faço uma solicitação de 12 parcelas de R$ 150,00?");
});
