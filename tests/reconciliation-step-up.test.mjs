import assert from "node:assert/strict";
import test from "node:test";
import { z } from "zod";
import { loadTs } from "./_ts-module.mjs";

const id = "00000000-0000-4000-8000-000000000320";
const details = { reason: "Conferência QA", evidence: "Comprovante QA", confirm: "yes" };
const redirect = href => { throw new Error(href); };
const { requireFreshMfa } = loadTs("src/lib/auth/step-up.ts", {
  "next/navigation": { redirect },
  "./step-up-target": loadTs("src/lib/auth/step-up-target.ts"),
});

for (const [action, fields] of [
  ["retryAsaasWebhook", { id }],
  ["reopenAsaasRefund", { ref: id }],
  ["recoverAsaasCharge", { operation_id: id, mode: "link" }],
  ["recoverAsaasCharge", { operation_id: id, mode: "confirm_absent" }],
  ["recoverStuckPayout", { payout_id: id, mode: "confirm_absent" }],
  ["prepareReconciliationLink", { ref: id }],
  ["confirmReconciliationLink", { request_id: id }],
  ["resolveReconciliation", { ref: id, kind: "unknown_charge", outcome: "unknown_charge", mode: "reprocess" }],
  ["resolveReconciliation", { ref: id, kind: "unknown_charge", outcome: "unknown_charge", mode: "external", resolution: "verified_no_movement" }],
  ["reopenReconciliation", { id }],
]) {
  test(`${action} ${fields.mode ?? ""} blocks stale confirmation before database or banking access`, async () => {
    const operations = [];
    const context = {
      membership: { role: "operator", active: true, operator_role: "finance" },
      user: { id },
      client: {
        auth: { getClaims: async () => ({ data: { claims: { aal: "aal2", amr: [{ method: "mfa/totp", timestamp: 1 }] } } }) },
        rpc: async name => { operations.push(name); return { error: { message: "fixture" } }; },
      },
    };
    const area = action === "reopenReconciliation" ? "financial-management" : "reconciliation-resolution";
    const actions = loadTs(`src/app/actions/${area}.ts`, {
      zod: { z },
      "@/lib/auth/access": { getAccessContext: async () => context },
      "@/lib/auth/step-up": { requireFreshMfa },
      "@/lib/operator/permissions": { operatorCan: () => true },
      "@/lib/preview/client": { isPreviewMode: async () => false },
      "@/lib/bank/asaas": { getBankConfig: () => { operations.push("provider config"); return null; } },
      "@/lib/supabase/admin": { createSupabaseAdminClient: () => { operations.push("admin client"); return null; } },
    });
    const form = new FormData();
    for (const [key, value] of Object.entries({ ...details, ...fields })) form.set(key, value);
    await assert.rejects(actions[action]({}, form), { message: /^\/entrar\/verificar\?confirmar=1/ });
    assert.deepEqual(operations, []);
  });
}

test("refund action uses the Asaas amount and passes the saved request to the ledger", async () => {
  const calls = [];
  const caseRow = { event_id: "production:evt_refund", charge_id: "asaas:production:pay_refund", outcome: "asaas:PAYMENT_PARTIALLY_REFUNDED", amount_cents: 5000 };
  const actions = loadTs("src/app/actions/reconciliation-resolution.ts", {
    zod: { z },
    "next/cache": { revalidatePath: () => {} },
    "@/lib/auth/access": { getAccessContext: async () => ({
      membership: { role: "operator", active: true, operator_role: "finance" },
      client: { rpc: (name, args) => {
        calls.push([name, args]);
        return name === "asaas_refund_case" ? { maybeSingle: async () => ({ data: caseRow }) } : Promise.resolve({ data: "approved" });
      } },
    }) },
    "@/lib/auth/step-up": { requireFreshMfa: async () => {} },
    "@/lib/operator/permissions": { operatorCan: () => true },
    "@/lib/preview/client": { isPreviewMode: async () => false },
    "@/lib/bank/asaas": { getBankConfig: () => ({ environment: "production" }), remoteChargeId: () => "pay_refund", amountToCents: amount => amount * 100 },
    "@/lib/bank/asaas-api": { getPayment: async () => ({ value: 50, refunds: [{ status: "DONE", value: 12.50 }] }), confirmedRefundCents: () => 1250 },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => ({ rpc: async (name, args) => { calls.push([name, args]); return {}; } }) },
  });
  const form = new FormData();
  const requestId = "00000000-0000-4000-8000-000000000340";
  for (const [key, value] of Object.entries({ ...details, ref: id, request_id: requestId, amount_cents: "5000" })) form.set(key, value);
  assert.ok((await actions.reopenAsaasRefund({}, form)).success);
  assert.deepEqual(calls, [
    ["asaas_refund_case", { p_id: id }],
    ["record_asaas_payment_review", { p_event_id: caseRow.event_id, p_charge_id: caseRow.charge_id, p_outcome: caseRow.outcome, p_amount_cents: 5000, p_refunded_cents: 1250 }],
    ["reopen_asaas_refunded_installment", { p_id: id, p_reason: details.reason, p_request_id: requestId, p_refunded_cents: 1250 }],
  ]);
});
