import assert from "node:assert/strict";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";
import { readSource } from "./_source.mjs";

test("container health check verifies database readiness instead of only the login route", () => {
  const route = readSource(new URL("../src/app/api/ready/route.ts", import.meta.url));
  const docker = readSource(new URL("../Dockerfile", import.meta.url));
  assert.match(route, /from\("stores"\)\.select\("id"\)\.limit\(1\)/);
  assert.match(route, /status: error \? 503 : 200/);
  assert.match(docker, /127\.0\.0\.1:3000\/api\/ready/);
});

test("readiness forwards a compatible Go response without caching", async () => {
  const calls = [];
  const { GET } = loadTs("src/app/api/ready/route.ts", {
    "next/server": { NextResponse: { json: (body, init) => Response.json(body, init) } },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => { throw new Error("Go response should return first"); } },
    fetch: async (url, init) => {
      calls.push({ url: String(url), init });
      return Response.json({ ready: true });
    },
  }, { GO_BACKEND_INTERNAL_URL: "http://go-backend.internal:8080" });
  const response = await GET();
  assert.equal(calls.length, 1);
  assert.equal(new URL(calls[0].url).pathname, "/api/ready");
  assert.equal(calls[0].init.cache, "no-store");
  assert.equal(calls[0].init.redirect, "manual");
  assert.ok(calls[0].init.signal instanceof AbortSignal);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(await response.json(), { ready: true });
});

test("readiness keeps the Supabase probe when Go is unavailable", async () => {
  const { GET } = loadTs("src/app/api/ready/route.ts", {
    "next/server": { NextResponse: { json: (body, init) => Response.json(body, init) } },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => ({ from: () => ({ select: () => ({ limit: async () => ({ error: null }) }) }) }) },
    fetch: async () => { throw new Error("Go unavailable"); },
  }, { GO_BACKEND_INTERNAL_URL: "http://go-backend.internal:8080" });
  const response = await GET();
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ready: true });
  assert.equal(response.headers.get("cache-control"), "no-store");
});

test("readiness keeps the Supabase probe when Go reports its database unavailable", async () => {
  const { GET } = loadTs("src/app/api/ready/route.ts", {
    "next/server": { NextResponse: { json: (body, init) => Response.json(body, init) } },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => ({ from: () => ({ select: () => ({ limit: async () => ({ error: null }) }) }) }) },
    fetch: async () => Response.json({ ready: false }, { status: 503 }),
  }, { GO_BACKEND_INTERNAL_URL: "http://go-backend.internal:8080" });
  const response = await GET();
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ready: true });
});
