import assert from "node:assert/strict";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";

const env = { STORE_HOST: "store.example.invalid", TURNSTILE_SITE_KEY: "site-qa", TURNSTILE_SECRET_KEY: "secret-qa" };

test("Turnstile requires a bounded token and rejects a different action or hostname", async () => {
  let answer = { success: true, hostname: env.STORE_HOST, action: "customer_login" };
  const requests = [];
  const { verifyTurnstile } = loadTs("src/lib/security/turnstile.ts", {
    "@/lib/public-app-hosts": { publicAppHosts: () => [env.STORE_HOST] },
    fetch: async (url, init) => { requests.push([url, JSON.parse(init.body)]); return Response.json(answer); },
  }, env);
  assert.equal(await verifyTurnstile(null, "customer_login"), "challenge_required");
  assert.equal(await verifyTurnstile("x".repeat(2049), "customer_login"), "challenge_required");
  assert.deepEqual(requests, []);
  assert.equal(await verifyTurnstile("qa-token", "ficha"), "challenge_required");
  assert.equal(await verifyTurnstile("qa-token", "customer_login"), "ok");
  answer = { success: true, hostname: "store-alias.example.invalid", action: "customer_login" };
  const { verifyTurnstile: verifyAlias } = loadTs("src/lib/security/turnstile.ts", {
    "@/lib/public-app-hosts": { publicAppHosts: () => [env.STORE_HOST, "store-alias.example.invalid"] },
    fetch: async () => Response.json(answer),
  }, env);
  assert.equal(await verifyAlias("qa-token", "customer_login"), "ok");
  assert.deepEqual(requests.at(-1), ["https://challenges.cloudflare.com/turnstile/v0/siteverify", { secret: "secret-qa", response: "qa-token" }]);
  answer = { success: true, hostname: "another.example.invalid", action: "customer_login" };
  assert.equal(await verifyTurnstile("qa-token", "customer_login"), "challenge_required");
  answer = { success: false, "error-codes": ["timeout-or-duplicate"] };
  assert.equal(await verifyTurnstile("qa-token", "customer_login"), "challenge_required");
});

test("a requested or partially configured Turnstile integration fails closed", async () => {
  for (const config of [{ TURNSTILE_REQUIRED: "true" }, { TURNSTILE_SITE_KEY: "site-qa" }, { TURNSTILE_SECRET_KEY: "secret-qa" }]) {
    const { verifyTurnstile } = loadTs("src/lib/security/turnstile.ts", {
      "@/lib/public-app-hosts": { publicAppHosts: () => [] },
    }, config);
    assert.equal(await verifyTurnstile("qa-token", "ficha"), "unavailable");
  }
  const { verifyTurnstile } = loadTs("src/lib/security/turnstile.ts", {
    "@/lib/public-app-hosts": { publicAppHosts: () => [env.STORE_HOST] },
    fetch: async () => { throw new Error("offline"); },
  }, env);
  assert.equal(await verifyTurnstile("qa-token", "ficha"), "unavailable");
});

test("requesting a login code or link stops before creating messages when Turnstile fails", async () => {
  for (const route of ["codigo", "link"]) {
    let verified = false;
    const { POST } = loadTs(`src/app/api/cliente/${route}/route.ts`, {
      "next/server": { NextResponse: Response, after: () => assert.fail("a refused challenge cannot schedule messages") },
      "@/lib/http/bounded-body": { readBoundedJson: request => request.json() },
      "@/lib/validation/cpf": { validCpf: cpf => cpf === "52998224725" },
      "@/lib/supabase/admin": { createSupabaseAdminClient: () => ({ rpc: () => assert.fail("a refused challenge cannot create credentials") }) },
      "@/lib/customer/request-origin": { checkCustomerRequestOrigin: async () => "ok" },
      "@/lib/security/turnstile": { turnstileFailure: async (token, action) => {
        assert.equal(token, "invalid-qa");
        assert.equal(action, "customer_login");
        verified = true;
        return Response.json({ error: "challenge_required" }, { status: 400 });
      } },
    });
    const response = await POST(new Request("https://store.example.invalid", {
      method: "POST", body: JSON.stringify({ cpf: "52998224725", challenge: "invalid-qa" }),
    }));
    assert.equal(response.status, 400);
    assert.equal(verified, true);
  }
});
