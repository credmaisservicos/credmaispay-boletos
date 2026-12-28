import assert from "node:assert/strict";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";

function buildAccess(membership) {
  const client = {
    auth: {
      getUser: async () => ({ data: { user: { id: "user-1", factors: [{ status: "verified" }] } }, error: null }),
      mfa: { getAuthenticatorAssuranceLevel: async () => ({ data: { currentLevel: "aal2" } }) },
    },
    from: () => ({
      select() { return this; },
      eq() { return this; },
      maybeSingle: async () => ({ data: membership, error: null }),
    }),
    rpc: async () => ({ data: false, error: null }),
  };
  const redirect = (location) => { throw Object.assign(new Error(`redirect:${location}`), { location }); };
  return loadTs("src/lib/auth/access.ts", {
    "next/navigation": { redirect },
    "next/server": { connection: async () => {} },
    "@/lib/preview/client": { isPreviewMode: async () => false, getPreviewAccessContext: async () => null },
    "@/lib/supabase/server": { createSupabaseServerClient: async () => client },
    "@/lib/store/active-unit.ts": { requestUnitSelection: async () => ({ requested: null, explicit: false, download: false }) },
    "@/lib/store/active-unit.mjs": { requireDownloadUnit: () => false, unitState: () => ({ selected: true, multi: false, needsChoice: false }) },
    "@/lib/operator/permissions": { operatorRoleOf: (value) => value?.operator_role ?? null },
    "@/lib/operator/function-roles": { operatorFunction: () => null },
    "@/lib/maintenance/year-end": loadTs("src/lib/maintenance/year-end.ts", {}, { NODE_ENV: "production" }),
  }, { NODE_ENV: "production" });
}

test("server access sends every non-admin membership to maintenance before MFA or data reads", async (t) => {
  t.mock.method(Date, "now", () => Date.parse("2026-12-28T12:00:00Z"));
  for (const membership of [
    { active: true, role: "store_admin", operator_role: null },
    { active: true, role: "operator", operator_role: "analyst" },
    { active: true, role: "operator", operator_role: "finance" },
    { active: true, role: "operator_function", operator_role: null },
  ]) {
    await assert.rejects(buildAccess(membership).getAccessContext(), (error) => error.location === "/recesso");
  }
});

test("active operator administrators keep their authenticated server access", async (t) => {
  t.mock.method(Date, "now", () => Date.parse("2026-12-28T12:00:00Z"));
  const access = await buildAccess({ active: true, role: "operator", operator_role: "admin" }).getAccessContext();
  assert.equal(access.membership.operator_role, "admin");
});
