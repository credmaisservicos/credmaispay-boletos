import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { settleWithin } from "../src/lib/http/settle-within.mjs";

test("a delivery that finishes in time returns its own result, including a failure", async () => {
  assert.equal(await settleWithin(Promise.resolve(false), 1_000), false);
  await assert.rejects(settleWithin(Promise.reject(new Error("down")), 1_000), /down/);
});

test("a slow delivery is reported as pending and still finishes", async () => {
  let done = false;
  const work = new Promise((resolve) => setTimeout(() => { done = true; resolve(true); }, 60));
  assert.equal(await settleWithin(work, 5), "pending");
  assert.equal(done, false);
  assert.equal(await work, true);
});

test("the two-step hook answers before the 5 s limit of Supabase Auth and reuses one idempotency key", () => {
  const route = readFileSync(new URL("../src/app/api/webhooks/auth-sms/route.ts", import.meta.url), "utf8");
  const limit = Number(route.match(/HOOK_ANSWER_MS = ([\d_]+)/)?.[1].replaceAll("_", ""));
  assert.ok(limit > 0 && limit <= 3_000);
  assert.match(route, /after\(\(\) => delivery\)/);
  assert.match(route, /"Idempotency-Key": `two-step\/\$\{request\.headers\.get\("webhook-id"\)\}`/);
  assert.ok(route.indexOf("validAuthHookSignature(") < route.indexOf("after(() => delivery)"));
});
