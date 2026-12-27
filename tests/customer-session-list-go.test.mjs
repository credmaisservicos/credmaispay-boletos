import test from "node:test";
import assert from "node:assert/strict";
import { loadTs } from "./_ts-module.mjs";

const token = "A".repeat(43);
const sessions = [{ id: "session", current: true }];

function setup({ goStatus = 200, goBody = sessions, rpcBody = null } = {}) {
  const calls = [];
  const customer = loadTs("src/lib/customer/session.ts", {
    "server-only": {},
    react: { cache: fn => fn },
    "next/headers": { cookies: async () => ({ get: () => undefined, getAll: () => [] }) },
    "next/navigation": { redirect: path => { throw new Error(path); } },
    "next/server": { NextResponse: { json: body => Response.json(body) } },
    "@/lib/supabase/env": {
      getPublicSupabaseConfig: () => ({ url: "https://supabase.test", publishableKey: "public-test" }),
      serverFetch: async (input, options) => {
        const url = String(input);
        calls.push([url, options]);
        if (url === "http://go.internal/api/actions/customer/session-list") return Response.json(goBody, { status: goStatus });
        return Response.json(rpcBody);
      },
    },
    "@/lib/logger": { logger: { warn() {}, error() {} } },
    "@/lib/customer/demo": { CUSTOMER_DEMO_COOKIE: "demo", customerDemoEnabled: () => false, demoCustomerOverview: async () => null },
    "./offline-code": { CUSTOMER_OFFLINE_COOKIE: "offline", CUSTOMER_OFFLINE_COOKIE_OPTIONS: {} },
    "./registration": { REGISTRATION_COOKIE: "registration", REGISTRATION_COOKIE_OPTIONS: {}, registrationSessionRpc: async () => null, registrationToken: async () => null },
  }, { GO_BACKEND_INTERNAL_URL: "http://go.internal" });
  return { customer, calls };
}

test("customer session list forwards the token to Go without caching", async () => {
  const s = setup();
  assert.deepEqual(await s.customer.customerSessions(token), sessions);
  assert.equal(s.calls.length, 1);
  assert.equal(s.calls[0][1].headers.authorization, `Bearer ${token}`);
  assert.equal(s.calls[0][1].cache, "no-store");
});

test("customer session list falls back to the existing RPC when Go is unavailable", async () => {
  const expected = [{ id: "fallback", current: true }];
  const s = setup({ goStatus: 503, rpcBody: expected });
  assert.deepEqual(await s.customer.customerSessions(token), expected);
  assert.equal(s.calls.length, 2);
  assert.match(s.calls[1][0], /\/rpc\/customer_sessions_list$/);
});

test("customer session list treats an invalid session as empty and rejects malformed Go data", async () => {
  const invalid = setup({ goStatus: 401 });
  assert.equal(await invalid.customer.customerSessions(token), null);
  const malformed = setup({ goBody: { sessions: [] }, rpcBody: sessions });
  assert.deepEqual(await malformed.customer.customerSessions(token), sessions);
});
