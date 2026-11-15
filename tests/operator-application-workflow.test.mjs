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
  ...overrides,
});

test("submitted application points the operator to the credit decision", () => {
  const workflow = operatorApplicationWorkflow(base({ assignedTo: "none" }));
  assert.equal(workflow.closed, false);
  const next = workflow.steps.find((step) => !step.done);
  assert.equal(next.label, "Registrar decisão");
  assert.equal(next.href, "#analise");
  assert.match(next.hint, /assuma/i);
});

test("approved application without a sale makes the waiting owner explicit", () => {
  const workflow = operatorApplicationWorkflow(base({ status: "approved", assignedTo: "none" }));
  const next = workflow.steps.find((step) => !step.done);
  assert.equal(next.label, "Aguardar a loja concluir a venda");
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

