import assert from "node:assert/strict";
import test from "node:test";
import { z } from "zod";
import { loadTs } from "./_ts-module.mjs";

const first = "00000000-0000-4000-8000-000000000321";
const second = "00000000-0000-4000-8000-000000000322";
const redirect = href => { throw new Error(href); };
const { requireFreshMfa } = loadTs("src/lib/auth/step-up.ts", {
  "next/navigation": { redirect },
  "./step-up-target": loadTs("src/lib/auth/step-up-target.ts"),
});

function access({ role = "store_admin", fresh = false, factors = [first, second], required = true, passwordChallenge = false, active = true } = {}) {
  const writes = [];
  const user = { email: "qa@example.invalid", factors: factors.map(item => typeof item === "string" ? { id: item, status: "verified", factor_type: "totp" } : item) };
  const context = {
    membership: { role, active },
    mfaEnabled: factors.length > 0,
    user,
    client: {
      auth: {
        getUser: async () => ({ data: { user: { ...user, id: first } }, error: null }),
        getClaims: async () => ({ data: { claims: { aal: "aal2", amr: [{ method: "mfa/totp", timestamp: fresh ? Math.floor(Date.now() / 1000) : 1 }] } } }),
        updateUser: async fields => {
          writes.push(fields);
          return { error: passwordChallenge && !fields.nonce ? { code: "reauthentication_needed" } : null };
        },
        reauthenticate: async () => { writes.push("reauthenticate"); return { error: null }; },
        mfa: {
          unenroll: async fields => { writes.push(fields); return { error: null }; },
          enroll: async fields => {
            writes.push(fields);
            return { data: { id: second, type: fields.factorType, totp: { qr_code: "synthetic-qr", secret: "synthetic-secret" } }, error: null };
          },
        },
      },
      from(table) {
        assert.equal(table, "user_memberships");
        return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { role, active }, error: null }) }) }) };
      },
      rpc: async () => ({ data: required, error: null }),
    },
  };
  return {
    writes,
    load: area => loadTs(`src/app/actions/${area}.ts`, {
      zod: { z },
      "@/lib/auth/access": { getAccessContext: async () => context },
      "@/lib/auth/step-up": { requireFreshMfa },
      "@/lib/preview/client": { isPreviewMode: async () => false },
      "@/lib/supabase/server": { createSupabaseServerClient: async () => context.client },
    }, { APP_URL: "https://store.example.invalid" }),
  };
}

test("email changes with MFA enabled require a fresh code before requesting confirmation", async () => {
  const stale = access();
  const fresh = access({ fresh: true });
  const form = new FormData();
  form.set("email", "new@example.invalid");
  await assert.rejects(stale.load("admin-management").requestAccessEmailChange({}, form), { message: /^\/entrar\/verificar\?/ });
  assert.deepEqual(stale.writes, []);
  assert.equal((await fresh.load("admin-management").requestAccessEmailChange({}, form)).ok, true);
  assert.deepEqual(fresh.writes, [{ email: "new@example.invalid" }]);
});

test("password changes with MFA enabled require a recent code before updating Auth", async () => {
  const stale = access();
  const fresh = access({ fresh: true });
  const password = "synthetic-QA-password";
  await assert.rejects(stale.load("account-security").changeAccountPassword(password), { message: /^\/entrar\/verificar\?/ });
  assert.deepEqual(stale.writes, []);
  assert.equal((await fresh.load("account-security").changeAccountPassword(password)).ok, true);
  assert.deepEqual(fresh.writes, [{ password }]);
});

test("the account form handles the native password reauthentication challenge", async () => {
  const fixture = access({ role: "store_staff", factors: [], passwordChallenge: true });
  const action = fixture.load("account-security").changeAccountPassword;
  const password = "synthetic-QA-password";
  const pending = await action(password);
  assert.equal(pending.needsCode, true);
  assert.deepEqual(fixture.writes, [{ password }, "reauthenticate"]);
  assert.equal((await action(password, "654321")).ok, true);
  assert.deepEqual(fixture.writes[2], { password, nonce: "654321" });
});

test("removing a factor needs a fresh code and leaves mandatory accounts protected", async () => {
  const stale = access();
  await assert.rejects(stale.load("account-security").removeAccountFactor(first), { message: /^\/entrar\/verificar\?/ });
  assert.deepEqual(stale.writes, []);
  for (const role of ["operator", "store_admin", "store_staff"]) {
    const required = access({ role, fresh: true, factors: [first] });
    assert.equal((await required.load("account-security").removeAccountFactor(first)).ok, false);
    assert.deepEqual(required.writes, []);
  }
  const fresh = access({ fresh: true });
  assert.equal((await fresh.load("account-security").removeAccountFactor(first)).ok, true);
  assert.deepEqual(fresh.writes, [{ factorId: first }]);
});

test("enrolling another factor checks a recent code before any Auth mutation", async () => {
  const existing = [{ id: first, status: "verified", factor_type: "totp" }];
  const stale = access({ factors: existing });
  await assert.rejects(stale.load("account-security").beginAccountFactor("phone", "11999990000"), { message: /^\/entrar\/verificar\?/ });
  assert.deepEqual(stale.writes, []);
  const fresh = access({ fresh: true, factors: [...existing,
    { id: "abandoned-phone", status: "unverified", factor_type: "phone" },
    { id: "other-setup", status: "unverified", factor_type: "totp" },
  ] });
  const result = await fresh.load("account-security").beginAccountFactor("phone", "11999990000");
  assert.deepEqual(result, { factorId: second, type: "phone" });
  assert.deepEqual(fresh.writes[0], { factorId: "abandoned-phone" });
  assert.equal(fresh.writes.length, 2);
  assert.equal(fresh.writes[1].phone, "+5511999990000");
});

test("an eligible first activation works while inactive and invalid requests do not touch Auth", async () => {
  const firstActivation = access({ role: "operator_function", factors: [] });
  const result = await firstActivation.load("account-security").beginAccountFactor("totp");
  assert.deepEqual(result, { factorId: second, type: "totp", qrCode: "synthetic-qr", secret: "synthetic-secret" });
  for (const [fixture, type, phone] of [
    [access({ active: false, factors: [] }), "totp", undefined],
    [access({ role: "unknown_role", factors: [] }), "totp", undefined],
    [access({ factors: [] }), "phone", "123"],
    [access({ fresh: true }), "totp", undefined],
  ]) {
    assert.equal(await fixture.load("account-security").beginAccountFactor(type, phone), null);
    assert.deepEqual(fixture.writes, []);
  }
});

test("street team members manage their own password and factors with the same recent-code rule", async () => {
  const stale = access({ role: "field_agent" });
  await assert.rejects(stale.load("account-security").changeAccountPassword("synthetic-QA-password"), { message: /^\/entrar\/verificar\?.*rua%2Fconta|^\/entrar\/verificar\?/ });
  assert.deepEqual(stale.writes, []);
  const fresh = access({ role: "field_agent", fresh: true });
  assert.equal((await fresh.load("account-security").changeAccountPassword("synthetic-QA-password")).ok, true);
  const enrolling = access({ role: "field_agent", factors: [] });
  assert.equal((await enrolling.load("account-security").beginAccountFactor("totp"))?.type, "totp");
});
