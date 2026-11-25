import assert from "node:assert/strict";
import test from "node:test";
import { describeGrantChanges, validProposalGrant } from "../src/app/unidades/equipe/grant-rules.ts";

test("criar solicitações exige as duas leituras na mesma unidade", () => {
  assert.equal(validProposalGrant({ propostas_criar: true, propostas_ler: true, clientes_ler: false }), false);
  assert.equal(validProposalGrant({ propostas_criar: true, propostas_ler: false, clientes_ler: true }), false);
  assert.equal(validProposalGrant({ propostas_criar: true, propostas_ler: true, clientes_ler: true }), true);
  assert.equal(validProposalGrant({ caixa_lancar: true }), true);
});

test("revisão separa permissões mantidas, concedidas e retiradas por unidade", () => {
  const actions = [
    { key: "propostas_ler", label: "Ver fichas" },
    { key: "vendas_concluir", label: "Concluir vendas" },
    { key: "caixa_lancar", label: "Lançar no caixa" },
  ];
  assert.deepEqual(describeGrantChanges(actions, { propostas_ler: true, vendas_concluir: true }, { propostas_ler: true, caixa_lancar: true }), {
    allowed: ["Ver fichas", "Lançar no caixa"],
    granted: ["Lançar no caixa"],
    revoked: ["Concluir vendas"],
  });
  assert.deepEqual(describeGrantChanges(actions, {}, { caixa_lancar: true }), {
    allowed: ["Lançar no caixa"],
    granted: ["Lançar no caixa"],
    revoked: [],
  });
});
