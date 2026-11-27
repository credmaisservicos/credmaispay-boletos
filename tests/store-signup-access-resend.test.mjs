import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";

const require = createRequire(import.meta.url);
const storeId = "80488f08-dd75-4bf3-85a3-bf4ee1e8986e";
const requestId = "9ecad068-8100-48e6-a2b5-0626ca0f3340";
const userId = "546ecfe0-7abe-46fa-905c-e539984f51f4";
const email = "responsavel@example.invalid";

function setup(data, { recent = true, admin = true } = {}) {
  const calls = [];
  const after = [];
  const client = { async rpc(name, args) {
    calls.push([name, args]);
    return name === "operator_store_signup_invitation" ? { data } : { error: null };
  } };
  const { resendApprovedStoreInvite } = loadTs("src/app/actions/store-signup.ts", {
    zod: require("zod"),
    "next/navigation": { redirect: path => { throw Error(path); } },
    "next/cache": { revalidatePath() {} },
    "next/server": { after: callback => after.push(callback) },
    "@/lib/auth/access": { getAccessContext: async () => ({ client, membership: { active: true, role: "operator", operator_role: admin ? "admin" : "analyst" } }) },
    "@/lib/operator/permissions": { operatorCan: role => role === "admin" },
    "@/lib/auth/step-up": { requireFreshMfa: async () => { if (!recent) throw Error("step-up"); } },
    "@/lib/auth/invite": { sendUserInvite: async (_client, target, panel) => { calls.push(["invite", target, panel]); return { ok: true, userId }; } },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => ({}) },
    "@/lib/messages/welcome": { sendCustomerMessage: async message => { calls.push(["approved", message]); return { email: true }; } },
  });
  const form = new FormData();
  form.set("store_id", storeId);
  form.set("email", "injetado@example.invalid");
  return { run: () => resendApprovedStoreInvite(form), calls, after };
}

test("resend uses the approved email and recovers a missing membership before sending the guide", async () => {
  const { run, calls, after } = setup({ state: "pending", request_id: requestId, store_name: "Loja QA", email, user_id: null, assigned: false });
  await assert.rejects(run, /reenvio=enviado/);
  assert.deepEqual(calls, [
    ["operator_store_signup_invitation", { p_store_id: storeId, p_claim: true }],
    ["invite", email, "store"],
    ["assign_store_membership", { p_user_id: userId, p_store_id: storeId, p_role: "store_admin" }],
  ]);
  assert.equal(after.length, 1);
  await after[0]();
  assert.equal(calls[3][1].idempotencyKey, `credmaispay-signup-approved-${requestId}`);
  assert.match(calls[3][1].emailText, /\/loja\/tutorial\/primeiro-dia/);
});

test("an existing verified account is linked without sending an invitation", async () => {
  const { run, calls } = setup({ state: "link", request_id: requestId, store_name: "Loja QA", email, user_id: userId, assigned: false });
  await assert.rejects(run, /reenvio=vinculado/);
  assert.deepEqual(calls.map(([name]) => name), ["operator_store_signup_invitation", "assign_store_membership"]);
});

test("resend stops before the provider when authorization, assurance or cooldown denies it", async () => {
  const denied = setup(null, { admin: false });
  const stale = setup(null, { recent: false });
  const cooldown = setup({ state: "cooldown" });
  await assert.rejects(denied.run, /acesso-negado/);
  await assert.rejects(stale.run, /step-up/);
  await assert.rejects(cooldown.run, /reenvio=cooldown/);
  assert.deepEqual([denied.calls.length, stale.calls.length, cooldown.calls.length], [0, 0, 1]);
});
