import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";
import { loadTs } from "./_ts-module.mjs";

const require = createRequire(import.meta.url);
const id = "00000000-0000-4000-8000-000000000731";
const redirect = href => { throw new Error(href); };
const { requireFreshMfa } = loadTs("src/lib/auth/step-up.ts", {
  "next/navigation": { redirect }, "./step-up-target": loadTs("src/lib/auth/step-up-target.ts"),
});

for (const [area, action, claimRpc] of [
  ["team", "setStaffActive", "set_store_staff_active"],
  ["network-team", "removeNetworkStaff", "remove_network_staff"],
]) {
  test(`${action} requires a recent factor before writing staff access`, async () => {
    const mutations = [];
    const now = Math.floor(Date.now() / 1000);
    let timestamp = now - 360;
    const query = { select: () => query, eq: () => query, maybeSingle: async () => ({ data: { user_id: id } }) };
    const client = {
      auth: { getClaims: async () => ({ data: { claims: { aal: "aal2", amr: [{ method: "mfa/totp", timestamp }] } } }) },
      from: () => query,
      rpc: async (name) => { if (name !== "store_team_is_centralized") mutations.push(name); return { data: false, error: null }; },
    };
    const context = { user: { id: "store-owner" }, membership: { role: "store_admin", store_id: "store-qa", active: true }, client };
    const actions = loadTs(`src/app/actions/${area}.ts`, {
      "next/navigation": { redirect }, "next/cache": { revalidatePath() {} }, zod: require("zod"),
      "@/lib/auth/access": { requireRole: async () => context, getAccessContext: async () => context },
      "@/lib/auth/step-up": { requireFreshMfa }, "@/lib/preview/client": { isPreviewMode: async () => false },
    });
    const form = new FormData();
    form.set("user_id", id);
    await assert.rejects(actions[action](form), { message: /^\/entrar\/verificar\?confirmar=1/ });
    assert.deepEqual(mutations, []);
    timestamp = now - 1;
    await assert.rejects(actions[action](form), { message: /^\/(loja|unidades)\/equipe\?/ });
    assert.deepEqual(mutations, [claimRpc]);
  });
}
