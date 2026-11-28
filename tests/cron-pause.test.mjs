import assert from "node:assert/strict";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";

const token = "synthetic-cron-secret";
const health = loadTs("src/lib/health.ts");
const boundedBody = loadTs("src/lib/http/bounded-body.ts");
const secrets = loadTs("src/lib/security/secret.ts");
const request = (body, secret = token) => new Request("https://example.invalid/api/cron/pausa", {
  method: "POST", headers: { authorization: "Bearer " + secret }, body,
});
const handler = (admin) => loadTs("src/app/api/cron/pausa/route.ts", {
  "@/lib/health": health, "@/lib/http/bounded-body": boundedBody, "@/lib/security/secret": secrets,
  "@/lib/supabase/admin": { createSupabaseAdminClient: () => admin },
}, { CRON_SECRET: token }).POST;

test("cron pause and resume require the cron secret and persist only the requested state", async () => {
  const calls = [];
  const post = handler({ rpc: async (...args) => { calls.push(args); return { error: null }; } });
  assert.equal((await post(request("pause", "wrong-secret"))).status, 401);
  for (const body of ["", "ignore", "pause" + " ".repeat(32)]) assert.equal((await post(request(body))).status, 400);
  assert.deepEqual(calls, []);
  assert.deepEqual(await (await post(request("pause"))).json(), { paused: true });
  assert.deepEqual(await (await post(request("resume"))).json(), { paused: false });
  assert.deepEqual(calls, [
    ["record_heartbeat", { p_job: "cron_pause", p_ok: true, p_details: { paused: true } }],
    ["record_heartbeat", { p_job: "cron_pause", p_ok: true, p_details: { paused: false } }],
  ]);
});

test("cron pause fails when its state cannot be recorded", async () => {
  assert.equal((await handler(null)(request("pause"))).status, 503);
  const post = handler({ rpc: async () => { throw new Error("offline"); } });
  assert.equal((await post(request("resume"))).status, 503);
});

test("an active pause suppresses application cadence but preserves backup alerts and resumes cadence afterward", () => {
  const now = Date.now();
  const pause = { job: "cron_pause", details: { paused: true } };
  const problems = health.heartbeatProblems([pause], now);
  assert.deepEqual(problems.map(({ job }) => job), ["backup"]);
  assert.ok(health.heartbeatProblems([{ ...pause, details: { paused: false } }], now).some(({ job }) => job === "notificacoes"));
});
