import assert from "node:assert/strict";
import test from "node:test";
import * as zod from "zod";
import { loadTs } from "./_ts-module.mjs";
import * as birthDate from "../src/lib/validation/customer-birth-date.ts";

const userId = "123e4567-e89b-42d3-a456-426614174000";

function invitation(mfaResult) {
  const calls = [];
  const action = loadTs("src/app/actions/field.ts", {
    "next/cache": { revalidatePath() {} },
    "next/navigation": { redirect(path) { throw Error(path); } },
    zod,
    "@/lib/validation/customer-birth-date": birthDate,
    "@/lib/auth/access": { getAccessContext: async () => ({
      membership: { active: true, role: "operator", operator_role: "admin" },
      client: { rpc: async (name) => {
        calls.push(name);
        return name === "operator_mfa_required" ? mfaResult : { error: null };
      } },
    }) },
    "@/lib/operator/permissions": { operatorCan: () => true },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => { calls.push("admin"); return {}; } },
    "@/lib/auth/invite": { findOrInviteUser: async () => { calls.push("invite"); return { ok: true, userId }; } },
  });

  const form = new FormData();
  form.set("kind", "coordinator");
  form.set("full_name", "Coordenadora QA");
  form.set("email", "coordenadora@example.test");
  return { calls, invite: () => action.saveFieldAgent(form) };
}

test("field invitation requires MFA before creating the administrative client", async () => {
  const { calls, invite } = invitation({ data: true, error: null });
  await assert.rejects(invite, /erro=mfa$/);
  assert.deepEqual(calls, ["operator_mfa_required"]);
});

test("field invitation fails closed when the MFA check is unavailable", async () => {
  for (const result of [{ data: null, error: { code: "08006" } }, { data: null, error: null }]) {
    const { calls, invite } = invitation(result);
    await assert.rejects(invite, /erro=configuracao$/);
    assert.deepEqual(calls, ["operator_mfa_required"]);
  }
});

test("authorized field invitation associates and configures the coordinator", async () => {
  const { calls, invite } = invitation({ data: false, error: null });
  await assert.rejects(invite, /salvo=1$/);
  assert.deepEqual(calls, ["operator_mfa_required", "admin", "invite", "set_field_agent", "set_field_seller_rate"]);
});
