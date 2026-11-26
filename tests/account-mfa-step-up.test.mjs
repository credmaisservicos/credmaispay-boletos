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

function access({ role = "store_admin", fresh = false, factors = [first, second], required = true, passwordChallenge = false } = {}) {
  const writes = [];
  const context = {
    membership: { role, active: true },
    mfaEnabled: factors.length > 0,
    user: { email: "qa@example.invalid", factors: factors.map(id => ({ id, status: "verified" })) },
    client: {
      auth: {
        getClaims: async () => ({ data: { claims: { aal: "aal2", amr: [{ method: "mfa/totp", timestamp: fresh ? Math.floor(Date.now() / 1000) : 1 }] } } }),
        updateUser: async fields => {
          writes.push(fields);
          return { error: passwordChallenge && !fields.nonce ? { code: "reauthentication_needed" } : null };
        },
        reauthenticate: async () => { writes.push("reauthenticate"); return { error: null }; },
        mfa: { unenroll: async fields => { writes.push(fields); return { error: null }; } },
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
