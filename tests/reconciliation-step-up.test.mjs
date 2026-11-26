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
