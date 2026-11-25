import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";

const health = loadTs("src/lib/health.ts", { "server-only": {} });

test("local Asaas webhook events are ignored until they have been pending for 15 minutes", () => {
  const now = Date.parse("2026-11-21T12:15:00Z");
  assert.equal(health.staleAsaasWebhookProblem(null, now), null);
  assert.equal(health.staleAsaasWebhookProblem("2026-11-21T12:00:01Z", now), null);
  assert.equal(health.staleAsaasWebhookProblem("2026-11-21T12:00:00Z", now), null);
  assert.equal(health.staleAsaasWebhookProblem("2026-11-21T11:59:59Z", now), "pending_events_over_15m");
});

test("notification heartbeat reports channel absence, send failures, and fee failures", () => {
  assert.equal(health.notificationHeartbeatError({ channelCount: 1, failed: 0, feeFailed: false }), null);
  assert.equal(health.notificationHeartbeatError({ channelCount: 0, failed: 0, feeFailed: false }), "no_channel_available");
  assert.equal(health.notificationHeartbeatError({ channelCount: 1, failed: 2, feeFailed: false }), "delivery_failed");
  assert.equal(health.notificationHeartbeatError({ channelCount: 0, failed: 1, feeFailed: true }), "fees_failed,no_channel_available,delivery_failed");
});

test("notification heartbeat reports failed reminder scheduling and promise claims", () => {
  assert.equal(health.notificationHeartbeatError({ channelCount: 1, failed: 0, feeFailed: false, overdueRemindersFailed: true }), "overdue_reminders_failed");
  assert.equal(health.notificationHeartbeatError({ channelCount: 1, failed: 0, feeFailed: false, promiseReminderClaimFailed: true }), "promise_reminders_claim_failed");
  assert.equal(health.notificationHeartbeatError({ channelCount: 1, failed: 0, feeFailed: false, overdueRemindersFailed: true, promiseReminderClaimFailed: true }), "overdue_reminders_failed,promise_reminders_claim_failed");
});

test("notification cron includes reminder claim failures in its recorded heartbeat", () => {
  const route = readFileSync(new URL("../src/app/api/cron/notificacoes/route.ts", import.meta.url), "utf8");
  assert.match(route, /overdueRemindersFailed\s*=\s*Boolean\(scheduleError\)/);
  assert.match(route, /promiseReminderClaimFailed\s*=\s*!\(await sendPromiseReminders/);
  assert.match(route, /notificationHeartbeatError\(\{[^}]*overdueRemindersFailed[^}]*promiseReminderClaimFailed/s);
});

test("enabled Asaas with invalid configuration is an operational problem", () => {
  assert.equal(health.asaasConfigurationProblem(true, false), "asaas_configuration_invalid");
  assert.equal(health.asaasConfigurationProblem(true, true), null);
  assert.equal(health.asaasConfigurationProblem(false, false), null);
});

test("configured bureau cron records its first queue-query failure and is required by health", () => {
  const cron = readFileSync(new URL("../src/app/api/cron/bureau/route.ts", import.meta.url), "utf8");
  const healthRoute = readFileSync(new URL("../src/app/api/cron/saude/route.ts", import.meta.url), "utf8");
  assert.match(cron, /if \(error\)[\s\S]*?admin\.rpc\("record_heartbeat",\s*\{\s*p_job:\s*"bureau",\s*p_ok:\s*false,\s*p_error:\s*"consultation_queue_unavailable"/);
  assert.ok(cron.indexOf('p_job: "bureau", p_ok: false') < cron.indexOf('error: heartbeatError ? "heartbeat_failed" : "query_failed"'));
  assert.match(healthRoute, /bureauConfigured\(\)[\s\S]{0,80}\["bureau"\]/);
});

test("failed notification queue items are included in health attention", () => {
  assert.equal(health.HEALTH_CHECKS.notifications_failed.alert, true);
  const problem = health.heartbeatProblems([
    { job: "notificacoes", last_run_at: "2026-11-21T12:00:00Z", last_ok_at: "2026-11-21T11:55:00Z", last_error: "no_channel_available", details: {} },
  ], Date.parse("2026-11-21T12:01:00Z")).find((item) => item.job === "notificacoes");
  assert.equal(problem?.problem, "falhou: no_channel_available");
});

test("a failed health alert is retried even when its previous successful send was recent", () => {
  assert.equal(typeof health.shouldSuppressHealthAlert, "function", "suppression must be testable as a pure health rule");
  if (typeof health.shouldSuppressHealthAlert !== "function") return;
  const now = Date.parse("2026-11-22T12:00:00Z");
  const previous = {
    job: "alerta", last_run_at: "2026-11-22T11:59:00Z", last_ok_at: null,
    last_error: "alert_email_failed", details: { signature: "asaas_webhook:pausado", sent_at: "2026-11-22T10:00:00Z" },
  };
  assert.equal(health.shouldSuppressHealthAlert(previous, "asaas_webhook:pausado", now), false);
  assert.equal(health.shouldSuppressHealthAlert({ ...previous, last_error: null }, "asaas_webhook:pausado", now), true);
  assert.equal(health.shouldSuppressHealthAlert({ ...previous, last_error: null }, "outro_problema", now), false);
});

test("notification cron names every failed routine RPC in its heartbeat and answers 503", () => {
  assert.equal(health.notificationHeartbeatError({ channelCount: 1, failed: 0, feeFailed: false, failedRoutines: ["lgpd_due", "broken_promises"] }), "lgpd_due_failed,broken_promises_failed");
  const route = readFileSync(new URL("../src/app/api/cron/notificacoes/route.ts", import.meta.url), "utf8");
  for (const error of ["expiredDeliveryError", "lgpdError", "scheduledError", "approvalError", "taskError", "restrictionError", "preapprovalError", "closeError", "promiseError"]) {
    assert.match(route, new RegExp(String.raw`routine\("[a-z_]+", ${error}\); if \(${error}\)`), error);
  }
  assert.equal((route.match(/notificationHeartbeatError\(\{[^}]*failedRoutines \}\)/g) ?? []).length, 3);
  assert.equal((route.match(/status: failedRoutines\.length \? 503 : 200/g) ?? []).length, 2);
  assert.match(route, /routineFailureCount = Number\(overdueRemindersFailed\) \+ Number\(promiseReminderClaimFailed\) \+ failedRoutines\.length/);
});
