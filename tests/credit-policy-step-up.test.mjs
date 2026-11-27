import assert from "node:assert/strict";
import test from "node:test";
import * as zod from "zod";
import { loadTs } from "./_ts-module.mjs";

const redirect = href => { throw new Error(href); };
const { requireFreshMfa } = loadTs("src/lib/auth/step-up.ts", {
  "next/navigation": { redirect },
  "./step-up-target": loadTs("src/lib/auth/step-up-target.ts"),
});
const storeId = "00000000-0000-4000-8000-000000000319";
const dualSettingsActions = new Set(["saveAutoApproval", "saveDefaultAddonRate", "savePlatformFees", "saveCollectionPolicy",
  "saveStoreFees", "saveAgreementMaxDiscount", "revertSettingsChange"]);

for (const [area, action, rpc, fields] of [
  ["flow", "saveApprovalValidity", "set_approval_validity", { approval_valid_days: "9" }],
  ["flow", "saveAutoApproval", "set_auto_approval", { auto_enabled: "on", auto_min_paid: "3", auto_max_reais: "500,00" }],
  ["improvements", "setCreditLimit", "set_cpf_credit_limit", { cpf: "12345678901", limit: "500,00" }],
  ["settings-revert", "revertSettingsChange", "revert_platform_settings", {
    event: "00000000-0000-4000-8000-000000000123", keys: "approval_valid_days",
  }],
  ["settings-revert", "approveFinancialSetting", "approve_financial_settings", { approval_id: storeId }],
  ["applications", "saveDefaultAddonRate", "set_default_payment_rates", {
    monthly_percent: "5", weekly_percent: "2", fortnightly_percent: "3",
  }],
  ["fees", "savePlatformFees", "set_platform_fees", {
    commission_percent: "10", monthly_fee: "129", setup_fee: "0", trial_days: "7", setup_block_days: "15", effective_on: "2027-01-31",
  }],
  ["fees", "saveCollectionPolicy", "set_collection_policy", {
    late_fee_percent: "2", late_interest_percent: "1", reminder_days_before: "3", overdue_reminder_days: "2,5",
  }],
  ["compliance", "saveStoreFees", "set_store_fees_with_setup", { store_id: storeId, commission_percent: "5" }],
  ["compliance", "saveAgreementMaxDiscount", "set_agreement_max_discount", { max_discount_percent: "25" }],
  ["settings-installments", "saveInstallmentLimits", "set_installment_limits", { max_installments: "12" }],
]) {
  test(`${action} requires recent MFA before writing credit policy`, async () => {
    const calls = [];
    const inputs = [];
    const now = Math.floor(Date.now() / 1000);
    let timestamp = now - 301;
    const confirms = action === "approveFinancialSetting";
    let result = confirms ? "approved" : undefined;
    const settings = { select: () => settings, eq: () => settings, maybeSingle: async () => ({ data: { max_installments_by_segment: {} } }) };
    const context = {
      membership: { active: true, role: "operator", operator_role: "admin" },
      client: {
        auth: { getClaims: async () => ({ data: { claims: { aal: "aal2", amr: [{ method: "mfa/totp", timestamp }] } } }) },
        rpc: async (name, args) => { calls.push(name); inputs.push(args); return { data: result, error: null }; },
        from: () => settings,
      },
    };
    const actions = loadTs(`src/app/actions/${area}.ts`, {
      "next/navigation": { redirect },
      "next/cache": { revalidatePath() {}, updateTag() {} },
      "@/lib/notice": { PLATFORM_NOTICE_TAG: "platform-panel-notice" },
      "@/lib/auth/access": { getAccessContext: async () => context },
      "@/lib/auth/step-up": { requireFreshMfa },
      "@/lib/operator/permissions": loadTs("src/lib/operator/permissions.ts"),
      "@/lib/operator/context": { requireOperatorPermission: async () => context },
      "@/lib/store/registration": { STORE_SEGMENTS: {} },
      "@/lib/operator/settings-history": { REVERTIBLE_SETTINGS: new Set(["approval_valid_days"]) },
      "@/app/operador/configuracoes/sections": { SETTINGS_SECTIONS: [] },
      "@/lib/ui/money": loadTs("src/lib/ui/money.ts"),
      "@/lib/validation/cpf": { validCpf: () => true },
      "@/lib/billing/payment-terms": { PAYMENT_FREQUENCIES: ["monthly", "weekly", "fortnightly"] },
      zod,
    });
    const form = new FormData();
    for (const [key, value] of Object.entries(fields)) form.set(key, value);
    await assert.rejects(actions[action](form), { message: /^\/entrar\/verificar\?confirmar=1/ });
    assert.deepEqual(calls, []);
    timestamp = now - 1;
    await assert.rejects(actions[action](form), { message: confirms ? "/operador/financeiro/aprovacoes?resultado=aplicada" : /^\/operador\/.*=1(?:#.*)?$/ });
    assert.deepEqual(calls, [rpc]);
    if (action === "savePlatformFees") assert.equal(inputs[0].p_effective_on, fields.effective_on);
    if (dualSettingsActions.has(action)) {
      result = "awaiting_second";
      await assert.rejects(actions[action](form), { message: "/operador/financeiro/aprovacoes?resultado=solicitada" });
      assert.deepEqual(calls, [rpc, rpc]);
    }
  });
}
