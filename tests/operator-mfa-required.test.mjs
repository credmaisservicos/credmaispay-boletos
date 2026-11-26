import assert from "node:assert/strict";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";
import { enrollQaOperatorMfa } from "./e2e/_operator-mfa.mjs";

function context({ role = "operator", operatorRole = "admin", factors = [], level = "aal1" } = {}) {
  const query = { select: () => query, eq: () => query, maybeSingle: async () => ({ data: { role, operator_role: operatorRole, active: true } }) };
  const { getAccessContext } = loadTs("src/lib/auth/access.ts", {
    "next/navigation": { redirect: path => { throw Error(path); } },
    "next/server": { connection: async () => undefined },
    "@/lib/preview/client": { isPreviewMode: async () => false },
    "@/lib/operator/permissions": loadTs("src/lib/operator/permissions.ts"),
    "@/lib/supabase/server": { createSupabaseServerClient: async () => ({
      auth: { getUser: async () => ({ data: { user: { id: "synthetic", factors } } }),
        mfa: { getAuthenticatorAssuranceLevel: async () => ({ data: { currentLevel: level } }) } },
      from: () => query,
    }) },
  });
  return getAccessContext;
}

test("a first-time operator goes directly to enrollment before any panel or action", async () => {
  await assert.rejects(context()(), { message: "/entrar/ativar" });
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
  const session = await enrollQaOperatorMfa(call, { user: { email: "qa-admin-fixture@example.com" }, access_token: "fixture-before" }, () => 59000);
  assert.equal(session.access_token, access_token);
  assert.equal(session.expires_at, 3659);
  assert.equal(paths.length, 3);
  await assert.rejects(enrollQaOperatorMfa(call, { user: { email: "operator@example.invalid" }, access_token: "fixture" }));
});
