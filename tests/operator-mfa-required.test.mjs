import assert from "node:assert/strict";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";
import { enrollQaMfa } from "./e2e/_operator-mfa.mjs";

function context({ role = "operator", operatorRole = "admin", factors = [], level = "aal1", owner = false, termsRequired = false, scopedRole = "collection" } = {}) {
  const query = { select: () => query, eq: () => query, maybeSingle: async () => ({ data: { role, operator_role: operatorRole, active: true } }) };
  const { getAccessContext } = loadTs("src/lib/auth/access.ts", {
    "next/navigation": { redirect: path => { throw Error(path); } },
    "next/server": { connection: async () => undefined },
    "@/lib/preview/client": { isPreviewMode: async () => false },
    "@/lib/maintenance/year-end": { isYearEndMaintenanceActive: () => false, isYearEndMaintenanceAdminMembership: () => true },
    "@/lib/operator/permissions": loadTs("src/lib/operator/permissions.ts"),
    "@/lib/operator/function-roles": loadTs("src/lib/operator/function-roles.ts"),
    "@/lib/store/active-unit.ts": { requestUnitSelection: async () => ({}) },
    "@/lib/store/active-unit.mjs": { requireDownloadUnit: () => false, unitState: () => ({ selected: true }) },
    "@/lib/supabase/server": { createSupabaseServerClient: async () => ({
      auth: { getUser: async () => ({ data: { user: { id: "synthetic", factors } } }),
        mfa: { getAuthenticatorAssuranceLevel: async () => ({ data: { currentLevel: level } }) } },
      from: () => query,
      async rpc(name) {
        if (name === "operator_function_profile") return { data: { function: scopedRole, needs_mfa: level !== "aal2", terms_required: termsRequired } };
        if (name === "store_access_terms_required") return { data: termsRequired };
        if (name === "store_owner_mfa_required") return { data: owner || role === "store_admin" };
        assert.equal(name, "current_unit");
        return { data: [{ store_id: "qa-store", role, units: 1 }] };
      },
    }) },
  });
  return getAccessContext;
}

test("a first-time operator goes directly to enrollment before any panel or action", async () => {
  await assert.rejects(context()(), { message: "/entrar/ativar" });
});

test("operadores e equipe do piloto aceitam o termo antes de abrir o painel", async () => {
  const operator = context({ factors: [{ status: "verified" }], level: "aal2", termsRequired: true });
  const employee = context({ role: "store_staff", termsRequired: true });
  await assert.rejects(operator(), { message: "/entrar/termo-de-acesso" });
  await assert.rejects(employee(), { message: "/entrar/termo-de-acesso?unidade=qa-store" });
  assert.equal((await operator(undefined, { allowPendingAccessTerms: true })).membership.role, "operator");
  assert.equal((await employee(undefined, { allowPendingAccessTerms: true })).membership.store_id, "qa-store");
  assert.equal((await context({ role: "field_agent", termsRequired: true })()).membership.role, "field_agent");
});

test("owners of either unit must enroll while ordinary staff can keep their existing login", async () => {
  await assert.rejects(context({ role: "store_admin" })(), { message: "/entrar/ativar" });
  await assert.rejects(context({ role: "store_staff", owner: true })(), { message: "/entrar/ativar" });
  assert.equal((await context({ role: "store_staff" })()).membership.store_id, "qa-store");
  assert.equal((await context({ role: "store_admin", factors: [{ status: "verified" }], level: "aal2" })()).membership.store_id, "qa-store");
});
test("an enrolled operator needs a verified AAL2 session, and other roles still retain their own rules", async () => {
  const factors = [{ status: "verified" }];
  await assert.rejects(context({ factors })(), { message: "/entrar/verificar" });
  assert.equal((await context({ factors, level: "aal2" })()).membership.role, "operator");
  assert.equal((await context({ role: "field_agent" })()).membership.role, "field_agent");
});

test("a verified operator without a valid role has no operator access", async () => {
  for (const operatorRole of [null, "unknown"]) {
    const getAccessContext = context({ operatorRole, factors: [{ status: "verified" }], level: "aal2" });
    assert.equal((await getAccessContext()).membership, null);
  }
});

test("the scoped operator uses native MFA and consent without receiving legacy membership", async () => {
  const role = "operator_function";
  const factors = [{ status: "verified" }];
  await assert.rejects(context({ role })(), { message: "/entrar/ativar" });
  const setup = await context({ role })(undefined, { allowScopedPasswordSetup: true });
  assert.equal(setup.scopedPasswordSetup, true);
  assert.equal(setup.membership, null);
  assert.equal(setup.operatorFunction, null);
  await assert.rejects(context({ role, factors })(), { message: "/entrar/verificar" });
  for (const scopedRole of ["collection", "support", "auditor"]) {
    const scoped = context({ role, scopedRole, factors, level: "aal2", termsRequired: true });
    await assert.rejects(scoped(), { message: "/entrar/termo-de-acesso" });
    const access = await scoped(undefined, { allowPendingAccessTerms: true });
    assert.equal(access.membership, null);
    assert.equal(access.operatorFunction, scopedRole);
  }
  const invalid = await context({ role, scopedRole: "admin", factors, level: "aal2" })();
  assert.equal(invalid.membership, null);
  assert.equal(invalid.operatorFunction, null);
});

test("password setup returns through MFA without changing the regular panel gate", async () => {
  const setup = { allowScopedPasswordSetup: true, allowPendingAccessTerms: true };
  for (const role of ["operator", "store_admin"]) {
    await assert.rejects(context({ role })(undefined, setup), { message: "/entrar/ativar?senha=1" });
    const factors = [{ status: "verified" }];
    await assert.rejects(context({ role, factors })(undefined, setup), { message: "/entrar/verificar?senha=1" });
    const elevated = context({ role, factors, level: "aal2", termsRequired: true });
    assert.equal((await elevated(undefined, setup)).membership.role, role);
    await assert.rejects(elevated(), /entrar\/termo-de-acesso/);
  }
});

test("the isolated browser suite enrolls the fixture through native Auth", async () => {
  const access_token = `fixture.${Buffer.from('{"aal":"aal2"}').toString("base64url")}.fixture`;
  const factor = "ae4db109-764c-4005-bdb3-1120edcdec3a";
  const paths = [];
  const call = async (_method, path, options) => {
    paths.push(path);
    if (path.endsWith("/challenge")) return { data: { id: "challenge" } };
    if (path.endsWith("/verify")) {
      assert.equal(options.body.code, "287082");
      return { data: { access_token, refresh_token: "fixture", expires_in: 3600 } };
    }
    return { data: { id: factor, totp: { secret: "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ" } } };
  };
  const session = await enrollQaMfa(call, { user: { email: "qa-admin-fixture@example.com" }, access_token: "fixture-before" }, () => 59000);
  assert.equal(session.access_token, access_token);
  assert.equal(session.expires_at, 3659);
  assert.equal(paths.length, 3);
  await assert.rejects(enrollQaMfa(call, { user: { email: "operator@example.invalid" }, access_token: "fixture" }));
});
