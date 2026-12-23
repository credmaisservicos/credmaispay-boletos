import assert from "node:assert/strict";
import test from "node:test";
import { readSource } from "./_source.mjs";

test("container health check verifies database readiness instead of only the login route", () => {
  const route = readSource(new URL("../src/app/api/ready/route.ts", import.meta.url));
  const docker = readSource(new URL("../Dockerfile", import.meta.url));
  assert.match(route, /from\("stores"\)\.select\("id"\)\.limit\(1\)/);
  assert.match(route, /status: error \? 503 : 200/);
  assert.match(docker, /127\.0\.0\.1:3000\/api\/ready/);
});
