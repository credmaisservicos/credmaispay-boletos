import assert from "node:assert/strict";
import test from "node:test";
import * as zod from "zod";
import { loadTs } from "./_ts-module.mjs";

const redirect = href => { throw new Error(href); };
const { requireFreshMfa } = loadTs("src/lib/auth/step-up.ts", {
  "next/navigation": { redirect },
  "./step-up-target": loadTs("src/lib/auth/step-up-target.ts"),
});
const objectId = "00000000-0000-4000-8000-000000000318";

for (const [area, action, rpc, fields] of [
  ["compliance", "writeOffInstallment", "write_off_installment", { installment_id: objectId, reason: "Ajuste QA" }],
  ["fees", "markStoreFeePaid", "mark_store_fee_paid", { fee_id: objectId, paid_on: "2026-11-25" }],
]) {
  test(`${action} waits for a recently confirmed code`, async () => {
    const calls = [];
    const now = Math.floor(Date.now() / 1000);
    let timestamp = now - 600;
    const context = {
      membership: { active: true, role: "operator", operator_role: "finance" },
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
      zod,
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
