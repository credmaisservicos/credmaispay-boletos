import assert from "node:assert/strict";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";

const { operatorApplicationWorkflow } = loadTs("src/lib/workflow/operator-application.ts");

const base = (overrides = {}) => ({
  status: "submitted",
  hasSale: false,
  contractStatus: null,
  entryCents: 0,
  entryStatus: "not_required",
  openInstallments: 0,
  assignedTo: "me",
  canCredit: true,
  canDecide: true,
  ...overrides,
});
test("submitted application points the operator to the credit decision", () => {
  const workflow = operatorApplicationWorkflow(base({ assignedTo: "none" }));
  assert.equal(workflow.closed, false);
  const next = workflow.steps.find((step) => !step.done);
  assert.equal(next.label, "Registrar decisão");
  assert.equal(next.href, "#analise");
  assert.equal(next.owner, "Equipe de crédito");
  assert.match(next.hint, /assuma/i);
});

test("the analyst who owns the request or another authorized administrator can act", () => {
  const cases = [
    [{ assignedTo: "me" }, "Registrar decisão", "Você"],
    [{ assignedTo: "other", canDecide: false }, "Acompanhar a análise", "Analista responsável"],
    [{ assignedTo: "other" }, "Registrar decisão", "Analista responsável ou administrador"],
    [{ assignedTo: "none", canCredit: false, canDecide: false }, "Acompanhar a análise", "Equipe de crédito"],
  ];
  for (const [input, label, owner] of cases) {
    const next = operatorApplicationWorkflow(base({ status: "in_review", ...input })).steps[0];
    assert.equal(next.label, label);
    assert.equal(next.owner, owner);
  }
});

test("draft and returned requests tell the operator what the store needs to do", () => {
  const draft = operatorApplicationWorkflow(base({ status: "draft" })).steps[0];
  assert.equal(draft.label, "Aguardar o envio da solicitação");
  assert.equal(draft.owner, "Loja");
  assert.equal(draft.href, undefined);
  const waiting = operatorApplicationWorkflow(base({ status: "needs_information" })).steps[0];
  assert.equal(waiting.owner, "Loja");
  assert.equal(waiting.href, "?aba=analise#pendencia");
});

test("approved application without a sale makes the waiting owner explicit", () => {
  const workflow = operatorApplicationWorkflow(base({ status: "approved", assignedTo: "none" }));
  const next = workflow.steps.find((step) => !step.done);
  assert.equal(next.label, "Aguardar a loja concluir a venda");
  assert.equal(next.owner, "Loja");
  assert.match(next.hint, /loja/i);
});

test("active sale points first to the contract and then to the entry", () => {
  const workflow = operatorApplicationWorkflow(base({ status: "sale_completed", hasSale: true, contractStatus: "pending", entryCents: 15000, entryStatus: "pending", openInstallments: 4 }));
  assert.equal(workflow.steps.find((step) => step.key === "contract").done, false);
  assert.equal(workflow.steps.find((step) => !step.done).label, "Aceitar o contrato");
  const paidContract = operatorApplicationWorkflow(base({ status: "sale_completed", hasSale: true, contractStatus: "accepted", entryCents: 15000, entryStatus: "pending", openInstallments: 4 }));
  assert.equal(paidContract.steps.find((step) => !step.done).label, "Aguardar pagamento da entrada");
});

test("a sale with no entry points to the collection queue", () => {
  const workflow = operatorApplicationWorkflow(base({ status: "sale_completed", hasSale: true, contractStatus: "accepted", openInstallments: 4 }));
  const next = workflow.steps.find((step) => !step.done);
  assert.equal(next.label, "Acompanhar cobranças");
  assert.equal(next.href, "?aba=cobranca#cobranca");
});

test("rejected and cancelled applications are explicitly closed", () => {
  for (const status of ["rejected", "cancelled"]) {
    const workflow = operatorApplicationWorkflow(base({ status }));
    assert.equal(workflow.closed, true);
    assert.equal(workflow.steps.length, 0);
  }
});

