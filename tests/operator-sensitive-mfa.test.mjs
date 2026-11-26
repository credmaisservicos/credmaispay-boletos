import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";
import { loadTs } from "./_ts-module.mjs";

const require = createRequire(import.meta.url);
const id = "00000000-0000-4000-8000-000000000701";
const redirect = path => { throw new Error(path); };
const { requireFreshMfa } = loadTs("src/lib/auth/step-up.ts", {
  "next/navigation": { redirect }, "./step-up-target": loadTs("src/lib/auth/step-up-target.ts"),
});

for (const [file, method, input, expectedRpc] of [
  ["operator-team", "setOperatorAccess", { user_id: id, operator_role: "analyst", active: "true" }, "set_operator_access"],
  ["payments", "approveStoreAdvance", { payout_id: id }, "approve_store_advance"],
  ["payments", "setStorePayoutDestination", { store_id: id, payout_method: "pix", payout_pix_key_type: "EMAIL", payout_destination: "qa@fixture.invalid" }, "set_store_payout_destination"],
]) {
  test(`${method} refuses an old factor before changing state and accepts a recent one`, async () => {
    const calls = [];
    const now = Math.floor(Date.now() / 1000);
    let timestamp = now - 310;
    const client = {
      auth: { getClaims: async () => ({ data: { claims: { aal: "aal2", amr: [{ method: "mfa/totp", timestamp }] } } }) },
      rpc: async (name) => { calls.push(name); return { error: null }; },
    };
    const actions = loadTs(`src/app/actions/${file}.ts`, {
      "next/navigation": { redirect }, "next/cache": { revalidatePath() {} }, zod: require("zod"),
      "@/lib/auth/access": { getAccessContext: async () => ({ client, membership: { role: "operator", operator_role: "admin", active: true } }) },
      "@/lib/auth/step-up": { requireFreshMfa },
      "@/lib/operator/permissions": loadTs("src/lib/operator/permissions.ts"),
      "@/lib/operator/store-directory.mjs": { operatorStoreHref: (storeId, _query, anchor) => `/operador/lojas/${storeId}${anchor}`, storeDirectoryQuery: () => "" },
    });
    const form = new FormData();
    for (const [key, value] of Object.entries(input)) form.set(key, value);
    await assert.rejects(actions[method](form), { message: /^\/entrar\/verificar\?confirmar=1&voltar=/ });
    assert.deepEqual(calls, []);
    timestamp = now - 10;
    await assert.rejects(actions[method](form), { message: /^\/operador\// });
    assert.deepEqual(calls, [expectedRpc]);
  });
}
