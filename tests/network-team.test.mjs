import assert from "node:assert/strict";
import test from "node:test";
import { validProposalGrant } from "../src/app/unidades/equipe/grant-rules.ts";

test("criar solicitações exige as duas leituras na mesma unidade", () => {
  assert.equal(validProposalGrant({ propostas_criar: true, propostas_ler: true, clientes_ler: false }), false);
  assert.equal(validProposalGrant({ propostas_criar: true, propostas_ler: false, clientes_ler: true }), false);
  assert.equal(validProposalGrant({ propostas_criar: true, propostas_ler: true, clientes_ler: true }), true);
  assert.equal(validProposalGrant({ caixa_lancar: true }), true);
});
