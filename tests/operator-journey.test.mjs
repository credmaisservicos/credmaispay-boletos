import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { queueReturnHref } from "../src/app/operador/queue-context.ts";
import { isReconciliationKind } from "../src/lib/operator/reconciliation.ts";

const read = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");

test("the credit desk keeps both authenticated list recuts, with exact boundaries", () => {
  const list = "/operador/solicitacoes?filtro=abertas&loja=2196db26-3497-4cb4-9e3d-057ee28aeffe&pagina=4&ref=referencia_selada";
  const queue = "/operador/fila?min=300%2C00&minhas=1&pagina=2";
  assert.equal(queueReturnHref(list), list);
  assert.equal(queueReturnHref(queue), queue);
  for (const other of ["https://other.example/operador/fila", "//other.example/operador/fila", "/operador/solicitacoes/123", "/loja/solicitacoes"]) {
    assert.equal(queueReturnHref(other), "/operador/fila");
  }
});

test("reconciliation accepts only actual operation kinds", () => {
  assert.equal(isReconciliationKind("payment_problem"), true);
  for (const kind of ["constructor", "toString", "__proto__", null, [], "new_kind"]) assert.equal(isReconciliationKind(kind), false);
});

test("company analysis uses CNPJ context and leaves personal credit tools for individuals", () => {
  const sequence = read("app/operador/analise/page.tsx");
  const detail = read("app/operador/solicitacoes/[id]/page.tsx");
  assert.match(sequence, /!company && customer && personalRef[\s\S]{0,200}Consultar bureau/);
  assert.match(sequence, /!company && customer && canCredit && <details className="aw-cpf-actions"/);
  assert.match(sequence, /<CompanyCreditContext company=\{company\}/);
  assert.match(detail, /<CompanyCreditContext company=\{company\}/);
});

test("the sequence keeps legacy prescriptions outside the optical credit workspace", () => {
  assert.ok(read("app/operador/analise/page.tsx").includes('.neq("document_type", "prescription")'));
});
