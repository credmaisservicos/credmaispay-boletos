import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("container health check verifies database readiness instead of only the login route", () => {
  const route = readFileSync(new URL("../src/app/api/ready/route.ts", import.meta.url), "utf8");
  const docker = readFileSync(new URL("../Dockerfile", import.meta.url), "utf8");
  assert.match(route, /from\("stores"\)\.select\("id"\)\.limit\(1\)/);
  assert.match(route, /status: error \? 503 : 200/);
  assert.match(docker, /127\.0\.0\.1:3000\/api\/ready/);
});
