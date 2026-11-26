import assert from "node:assert/strict";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";

const redirect = href => { throw new Error(href); };
const { requireFreshMfa } = loadTs("src/lib/auth/step-up.ts", {
  "next/navigation": { redirect },
  "./step-up-target": loadTs("src/lib/auth/step-up-target.ts"),
});

for (const [area, action, rpc, fields] of [
  ["flow", "saveApprovalValidity", "set_approval_validity", { approval_valid_days: "9" }],
  ["flow", "saveAutoApproval", "set_auto_approval", { auto_enabled: "on", auto_min_paid: "3", auto_max_reais: "500,00" }],
  ["improvements", "setCreditLimit", "set_cpf_credit_limit", { cpf: "12345678901", limit: "500,00" }],
  ["settings-revert", "revertSettingsChange", "revert_platform_settings", {
    event: "00000000-0000-4000-8000-000000000123", keys: "approval_valid_days",
  }],
]) {
  test(`${action} requires recent MFA before writing credit policy`, async () => {
    const calls = [];
    const now = Math.floor(Date.now() / 1000);
    let timestamp = now - 301;
    const context = {
      membership: { active: true, role: "operator", operator_role: "admin" },
      client: {
        auth: { getClaims: async () => ({ data: { claims: { aal: "aal2", amr: [{ method: "mfa/totp", timestamp }] } } }) },
        rpc: async name => { calls.push(name); return { error: null }; },
      },
    };
    const actions = loadTs(`src/app/actions/${area}.ts`, {
      "next/navigation": { redirect },
      "next/cache": { revalidatePath() {} },
      "@/lib/auth/access": { getAccessContext: async () => context },
      "@/lib/auth/step-up": { requireFreshMfa },
      "@/lib/operator/permissions": loadTs("src/lib/operator/permissions.ts"),
      "@/lib/operator/settings-history": { REVERTIBLE_SETTINGS: new Set(["approval_valid_days"]) },
      "@/app/operador/configuracoes/sections": { SETTINGS_SECTIONS: [] },
      "@/lib/ui/money": loadTs("src/lib/ui/money.ts"),
      zod: await import("zod"),
    });
    const form = new FormData();
    for (const [key, value] of Object.entries(fields)) form.set(key, value);
    await assert.rejects(actions[action](form), { message: /^\/entrar\/verificar\?confirmar=1/ });
    assert.deepEqual(calls, []);
    timestamp = now - 1;
    await assert.rejects(actions[action](form), { message: /^\/operador\/.*=1$/ });
    assert.deepEqual(calls, [rpc]);
  });
}
