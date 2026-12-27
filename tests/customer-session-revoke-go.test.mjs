import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { loadTs } from "./_ts-module.mjs";

const require = createRequire(import.meta.url);
const token = "A".repeat(43);
const id = "123e4567-e89b-12d3-a456-426614174000";

function setup({ goStatus = 200, goResult = "ok", goError = null, rpcResult = "ok" } = {}) {
  const calls = [];
  const cleared = [];
  const actions = loadTs("src/app/cliente/(app)/seguranca/actions.ts", {
    "next/cache": { revalidatePath: path => calls.push(["revalidate", path]) },
    "next/headers": { cookies: async () => ({ set: (...args) => cleared.push(args) }) },
    "next/navigation": { redirect: path => { throw new Error(path); } },
    zod: require("zod"),
    "@/lib/customer/session": {
      CUSTOMER_COOKIE: "customer", CUSTOMER_COOKIE_OPTIONS: { secure: true, path: "/" },
      LEGACY_CUSTOMER_COOKIE: "legacy", customerToken: async () => token,
      customerRpc: async (...args) => { calls.push(["rpc", ...args]); return rpcResult; },
    },
    "@/lib/customer/offline-code": { CUSTOMER_OFFLINE_COOKIE: "offline", CUSTOMER_OFFLINE_COOKIE_OPTIONS: { secure: true, path: "/" } },
    "@/lib/push/send": { vapidPublicKey: () => "public-test" },
    "@/lib/store/customer-network-transfer": { TRANSFER_CONSENT_VERSION: 1 },
    fetch: async (url, options) => {
      calls.push(["fetch", String(url), options]);
      if (goError) throw goError;
      return Response.json({ result: goResult }, { status: goStatus });
    },
  }, { GO_BACKEND_INTERNAL_URL: "http://go.internal" });
  const form = new FormData();
  form.set("id", id);
  return { action: () => actions.revokeSession(form), calls, cleared, form };
}

test("customer session revoke forwards only the token and the validated target to Go", async () => {
  const s = setup({ goResult: "not_found" });
  await assert.rejects(s.action(), error => error.message === "/cliente/seguranca?saiu=1");
  const request = s.calls.find(call => call[0] === "fetch");
  assert.equal(request[1], "http://go.internal/api/actions/customer/revoke-session");
  assert.equal(request[2].headers.authorization, `Bearer ${token}`);
  assert.deepEqual(JSON.parse(request[2].body), { id });
  assert.equal(s.calls.some(call => call[0] === "rpc"), false);
});

test("customer session revoke falls back after a Go outage and preserves current-session logout", async () => {
  const outage = setup({ goStatus: 503 });
  await assert.rejects(outage.action(), error => error.message === "/cliente/seguranca?saiu=1");
  assert.equal(outage.calls.filter(call => call[0] === "rpc").length, 1);

  const transport = setup({ goError: new Error("connection lost") });
  await assert.rejects(transport.action(), error => error.message === "/cliente/seguranca?saiu=1");
  assert.equal(transport.calls.filter(call => call[0] === "rpc").length, 1);

  const current = setup({ goStatus: 401 });
  current.form.set("current", "1");
  await assert.rejects(current.action(), error => error.message === "/cliente");
  assert.equal(current.cleared.length, 3);
  assert.equal(current.calls.some(call => call[0] === "rpc"), false);
});

test("invalid customer session target stops before Go or the RPC", async () => {
  const s = setup();
  s.form.set("id", "not-a-uuid");
  await assert.rejects(s.action(), error => error.message === "/cliente/seguranca");
  assert.equal(s.calls.some(call => call[0] === "fetch" || call[0] === "rpc"), false);
});
