import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";
import { loadTs } from "./_ts-module.mjs";

const require = createRequire(import.meta.url);
const installmentId = "00000000-0000-4000-8000-000000000001";
const applicationId = "00000000-0000-4000-8000-000000000002";

function setup(operatorRole) {
  const prepared = [], released = [], rpcCalls = [], revalidated = [];
  const context = {
    membership: { active: true, role: "operator", operator_role: operatorRole },
    client: { rpc: async (name, args) => { rpcCalls.push({ name, args }); return { error: null }; } },
  };
  const actions = loadTs("src/app/actions/agreements.ts", {
    "next/cache": { revalidatePath: path => revalidated.push(path) },
    "next/navigation": { redirect: path => { throw Object.assign(new Error(path), { path }); } },
    zod: require("zod"),
    "@/app/actions/wave2": { notifyProposal: async () => {} },
    "@/lib/billing/manual-payment-methods": loadTs("src/lib/billing/manual-payment-methods.ts"),
    "@/lib/auth/access": { getAccessContext: async () => context },
    "@/lib/auth/step-up": { requireFreshMfa: async () => {} },
    "@/lib/operator/permissions": { operatorCan: (role, permission) => role === "admin" || (role === "finance" && permission === "finance") },
    "@/lib/bank/manual-writeoff": {
      prepareManualWriteoff: async (...args) => { prepared.push(args); return "reservation-1"; },
      releaseManualWriteoff: async id => { released.push(id); },
    },
  });
  const form = new FormData();
  form.set("agreement_installment_id", installmentId);
  form.set("application_id", applicationId);
  form.set("paid_on", "2026-11-22");
  form.set("method", "pix");
  form.set("reason", "Pagamento externo");
  form.set("evidence", "Recibo 14");
  return { actions, form, prepared, released, rpcCalls, revalidated, client: context.client };
}

test("operator without finance permission is denied before preparing or cancelling charges", async () => {
  const s = setup("analyst");
  await assert.rejects(s.actions.markAgreementInstallmentPaid(s.form), error => error.path === "/acesso-negado");
  assert.deepEqual(s.prepared, []);
  assert.deepEqual(s.rpcCalls, []);
});

test("finance operator prepares the write-off and retains the database RPC check", async () => {
  const s = setup("finance");
  await assert.rejects(s.actions.markAgreementInstallmentPaid(s.form), error => error.path === `/operador/solicitacoes/${applicationId}?baixa=1`);
  assert.deepEqual(s.prepared, [["agreement_installment", installmentId, "2026-11-22", null, s.client, "Forma: Pix · Motivo: Pagamento externo · Comprovante: Recibo 14"]]);
  assert.deepEqual(s.rpcCalls, [{
    name: "mark_agreement_installment_paid",
    args: {
      p_id: installmentId,
      p_paid_on: "2026-11-22",
      p_note: "Forma: Pix · Motivo: Pagamento externo · Comprovante: Recibo 14",
      p_received_cents: null,
      p_reservation_id: "reservation-1",
    },
  }]);
  assert.deepEqual(s.released, []);
});
test("operator without an assigned role cannot prepare or cancel charges", async () => {
  const s = setup(null);
  await assert.rejects(s.actions.markAgreementInstallmentPaid(s.form), error => error.path === "/acesso-negado");
  assert.deepEqual(s.prepared, []);
  assert.deepEqual(s.rpcCalls, []);
});
