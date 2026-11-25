import assert from "node:assert/strict";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";

const { checkVisionReadiness } = loadTs("src/lib/vision/readiness.ts");

test("Vision readiness authenticates and requires the worker to report ready", async () => {
  let request;
  const ready = await checkVisionReadiness("http://vision.internal/", "private-token", async (url, options) => {
    request = { url, options };
    return Response.json({ ready: true });
  });
  assert.equal(ready, true);
  assert.equal(request.url, "http://vision.internal/readyz");
  assert.equal(request.options.headers.Authorization, "Bearer private-token");
  assert.equal(request.options.cache, "no-store");
});

test("Vision readiness fails closed for unhealthy, malformed, or unreachable workers", async () => {
  assert.equal(await checkVisionReadiness("http://vision.internal", "token", async () => new Response("down", { status: 503 })), false);
  assert.equal(await checkVisionReadiness("http://vision.internal", "token", async () => new Response("not-json", { status: 200 })), false);
  assert.equal(await checkVisionReadiness("http://vision.internal", "token", async () => { throw Error("offline"); }), false);
});
