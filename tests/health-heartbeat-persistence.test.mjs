import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";

const source = path => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const { heartbeatWriteError } = loadTs("src/lib/health.ts", { "server-only": {} });

test("health heartbeat persistence reports database errors and thrown failures", async () => {
  assert.equal(typeof heartbeatWriteError, "function");
  assert.equal(await heartbeatWriteError(async () => ({ error: null })), null);
  assert.equal(await heartbeatWriteError(async () => ({ error: { code: "XX000" } })), "XX000");
  assert.equal(await heartbeatWriteError(async () => { throw new Error("database offline"); }), "unknown");
});

test("health cron checks heartbeat writes and fails closed when one cannot be saved", () => {
  const route = source("src/app/api/cron/saude/route.ts");
  assert.match(route, /const recordHeartbeat = async/);
  assert.match(route, /heartbeat_persistence_failed/);
  assert.match(route, /status:\s*503/);
  assert.doesNotMatch(route, /await admin\.rpc\("record_heartbeat"/);
});

test("main container healthcheck verifies database readiness", () => {
  const dockerfile = source("Dockerfile");
  const healthcheck = dockerfile.match(/HEALTHCHECK[\s\S]*?\nCMD \["node", "server\.js"\]/)?.[0] ?? "";
  assert.match(healthcheck, /\/api\/ready/);
  assert.doesNotMatch(healthcheck, /\/entrar/);
});
