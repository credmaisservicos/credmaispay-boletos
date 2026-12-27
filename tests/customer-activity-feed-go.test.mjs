import test from "node:test";
import assert from "node:assert/strict";
import { loadTs } from "./_ts-module.mjs";

const token = "A".repeat(43);
const feed = { announcements: [], notices: [{ id: "notice" }], preferences: [] };

function setup({ goStatus = 200, goBody = feed, rpc = {} } = {}) {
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
        if (url === "http://go.internal/api/actions/customer/activity-feed") return Response.json(goBody, { status: goStatus });
        const name = url.split("/rpc/")[1];
        return Response.json(rpc[name] ?? null);
      },
    },
    "@/lib/logger": { logger: { warn() {}, error() {} } },
    "@/lib/customer/demo": { CUSTOMER_DEMO_COOKIE: "demo", customerDemoEnabled: () => false, demoCustomerOverview: async () => null },
    "./offline-code": { CUSTOMER_OFFLINE_COOKIE: "offline", CUSTOMER_OFFLINE_COOKIE_OPTIONS: {} },
    "./registration": { REGISTRATION_COOKIE: "registration", REGISTRATION_COOKIE_OPTIONS: {}, registrationSessionRpc: async () => null, registrationToken: async () => null },
  }, { GO_BACKEND_INTERNAL_URL: "http://go.internal" });
  return { customer, calls };
}

test("customer activity feed forwards the token to Go and returns all three lists", async () => {
  const s = setup();
  assert.deepEqual(await s.customer.customerActivityFeed(token), feed);
  assert.equal(s.calls.length, 1);
  assert.equal(s.calls[0][1].method, "POST");
  assert.equal(s.calls[0][1].headers.authorization, `Bearer ${token}`);
  assert.equal(s.calls[0][1].cache, "no-store");
});

test("customer activity feed preserves partial Next results when Go is unavailable", async () => {
  const s = setup({ goStatus: 503, rpc: {
    customer_announcements_list: null,
    customer_notices_list: [{ id: "notice" }],
    customer_activity_preferences: [],
  } });
  assert.deepEqual(await s.customer.customerActivityFeed(token), { announcements: null, notices: [{ id: "notice" }], preferences: [] });
  assert.deepEqual(s.calls.map(([url]) => url.split("/rpc/")[1] ?? "go"), ["go", "customer_announcements_list", "customer_notices_list", "customer_activity_preferences"]);
});

test("customer activity feed rejects malformed Go shape and falls back to the existing RPCs", async () => {
  const s = setup({ goBody: { announcements: "not-a-list", notices: [], preferences: [] }, rpc: {
    customer_announcements_list: [{ id: "announcement" }],
    customer_notices_list: [],
    customer_activity_preferences: [],
  } });
  assert.deepEqual(await s.customer.customerActivityFeed(token), { announcements: [{ id: "announcement" }], notices: [], preferences: [] });
  assert.equal(s.calls.length, 4);
});
