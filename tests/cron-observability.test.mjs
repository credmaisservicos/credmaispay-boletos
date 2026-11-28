import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { z } from "zod";
import { loadTs } from "./_ts-module.mjs";
import * as customerEmail from "../src/lib/customer/email.ts";

const health = loadTs("src/lib/health.ts", { "server-only": {} });

test("AI health marks a saturated sample and separates unavailable OCR counts from zero", () => {
  assert.deepEqual(health.aiBatchSummary({ extratos_amostrados: null, parecer_amostrados: 50, parecer_limite_amostra: 50, parecer_reservados: 3, parecer_ms: 1500 }), [
    "Extratos · amostra da fila indisponível", "Parecer · 50 na amostra (limite atingido), 3 reservados, 1,5 s",
  ]);
  assert.deepEqual(health.aiBatchSummary({ extratos_amostrados: 0, extratos_limite_amostra: 40, extratos_reservados: 0, extratos_ms: 5 }), [
    "Extratos · 0 na amostra, 0 reservados, 0,01 s",
  ]);
  assert.deepEqual(health.aiBatchSummary({ reviewed: 20 }), []);
});

test("monthly worker claims a bounded batch and uses one total for the operator report", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2027-01-02T12:00:00Z") });
  const summary = { submitted: 3001, approved: 3000, sales: 2000, sales_cents: 500000, payouts_cents: 400000, forms: 4000 };
  const operator = { delivery_id: "operator", delivery_token: "claim", payload: { month: "2026-12-01", store_id: null, emails: ["reports@example.invalid"] } };
  const store = { delivery_id: "store", delivery_token: "claim", payload: { month: "2026-12-01", store_id: "store", store_name: "Store without recipients", emails: [] } };
  const rpcCalls = [], emails = [], transitions = [];
  const admin = { rpc: async (name, args) => { rpcCalls.push([name, args]); return { data: name === "claim_monthly_report_batch" ? [operator, store] : summary }; } };
  const { POST } = loadTs("src/app/api/cron/resumos/route.ts", {
    "next/server": { NextResponse: { json: Response.json } },
    "@/lib/health": { ...health, monthlyReportsConfigured: () => true },
    "@/lib/email/layout": { emailLayout: (data) => JSON.stringify(data) },
    "@/lib/messages/delivery": { sendDeliveryEmail: async (data) => { emails.push(data); return "accepted"; } },
    "@/lib/messages/operational": {
      beginOperationalDelivery: async (_, claim) => { transitions.push(["begin", claim.delivery_id]); return true; },
      finishOperationalDelivery: async (_, claim, channels) => { transitions.push([channels.email, claim.delivery_id]); return true; },
    },
    "@/lib/security/secret": { bearerMatches: (header, secret) => header === `Bearer ${secret}` },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => admin },
    "@/lib/logger": { logger: { error() {}, warn() {} } },
  }, { CRON_SECRET: "test-secret", RESEND_API_KEY: "fake", RESEND_FROM_EMAIL: "from@example.invalid", ADMIN_HOST: "admin.example.invalid" });
  const request = (authorization) => new Request("https://app.test/api/cron/resumos", { method: "POST", headers: authorization ? { authorization } : {} });
  assert.equal((await POST(request())).status, 401);
  const response = await POST(request("Bearer test-secret"));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { claimed: 2, sent: 1, skipped: 1, failed: 0 });
  assert.deepEqual(rpcCalls, [["claim_monthly_report_batch", { p_enqueue_month: "2026-12-01", p_limit: 8 }], ["store_month_summary", { p_store_id: null, p_month: "2026-12-01" }], ["record_heartbeat", {
    p_job: "resumos", p_ok: true, p_details: { claimed: 2, sent: 1, skipped: 1, failed: 0, unconfirmed: 0, duration_ms: 0 },
  }]]);
  assert.deepEqual(transitions, [["begin", "operator"], ["accepted", "operator"], ["skipped", "store"]]);
  assert.deepEqual(emails[0].to, ["reports@example.invalid"]);
  assert.match(emails[0].html, /3001/);
  assert.match(emails[0].html, /\/operador\/fechamento\?mes=2026-12/);
});

test("monthly report monitoring preserves outcomes when either state write fails", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2027-01-04T12:00:00Z") });
  const delivery = { delivery_id: "operator", delivery_token: "claim", payload: { month: "2026-12-01", store_id: null, emails: ["reports@example.invalid"] } };
  const heartbeats = [];
  let claimFailed = false;
  let finishOK = true;
  let writeFailed = false;
  let configured = false;
  const admin = { rpc: async (name, args) => {
    if (name === "claim_monthly_report_batch") return claimFailed ? { error: { code: "expired" } } : { data: [delivery], error: null };
    if (name === "store_month_summary") return { data: { submitted: 2, approved: 1, sales: 1, sales_cents: 500, payouts_cents: 400, forms: 3 }, error: null };
    assert.equal(name, "record_heartbeat");
    heartbeats.push(args);
    if (writeFailed) throw new Error("disconnected");
    return { error: null };
  } };
  const { POST } = loadTs("src/app/api/cron/resumos/route.ts", {
    "next/server": { NextResponse: { json: Response.json } },
    "@/lib/health": { ...health, monthlyReportsConfigured: () => configured },
    "@/lib/email/layout": { emailLayout: () => "test" },
    "@/lib/messages/delivery": { sendDeliveryEmail: async () => "accepted" },
    "@/lib/messages/operational": { beginOperationalDelivery: async () => true, finishOperationalDelivery: async () => finishOK },
    "@/lib/security/secret": { bearerMatches: () => true },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => admin },
    "@/lib/logger": { logger: { error() {}, warn() {} } },
  });
  const run = () => POST(new Request("https://app.test/api/cron/resumos", { method: "POST" }));
  assert.deepEqual(await (await run()).json(), { skipped: "email_not_configured" });
  assert.equal(heartbeats.length, 0);
  configured = true;
  claimFailed = true;
  let response = await run();
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: "claim_failed" });
  assert.deepEqual(heartbeats.at(-1), { p_job: "resumos", p_ok: false, p_error: "claim_failed",
    p_details: { claimed: 0, sent: 0, skipped: 0, failed: 0, unconfirmed: 0, duration_ms: 0 } });
  claimFailed = false;
  finishOK = false;
  response = await run();
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { claimed: 1, sent: 1, skipped: 0, failed: 0, error: "delivery_state_unconfirmed" });
  assert.equal(heartbeats.at(-1).p_details.unconfirmed, 1);
  finishOK = true;
  writeFailed = true;
  response = await run();
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { claimed: 1, sent: 1, skipped: 0, failed: 0, error: "heartbeat_failed" });
});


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
  assert.match(healthRoute, /requiredHeartbeatJobs\(\{[\s\S]*?bureau: bureauConfigured\(\)/);
  const inbox = readFileSync(new URL("../src/app/operador/caixa/page.tsx", import.meta.url), "utf8");
  assert.match(inbox, /const requiredJobs = requiredHeartbeatJobs\(\{[\s\S]*?asaasConfigured: Boolean\(getBankConfig\(\)\)[\s\S]*?bureau: bureauConfigured\(\)/);
  assert.match(inbox, /heartbeatProblems\([^;]+, now, requiredJobs\)/);
});

test("monthly report health can omit an intentionally unscheduled provider", () => {
  const email = { RESEND_API_KEY: "fake", RESEND_FROM_EMAIL: "from@example.invalid" };
  const configured = loadTs("src/lib/health.ts", { "server-only": {} }, email);
  assert.equal(configured.monthlyReportsScheduled(), true);
  const unscheduled = loadTs("src/lib/health.ts", { "server-only": {} }, { ...email, MONTHLY_REPORTS_SCHEDULED: "false" });
  assert.equal(unscheduled.monthlyReportsConfigured(), true);
  assert.equal(unscheduled.monthlyReportsScheduled(), false);
  assert.equal(health.monthlyReportsScheduled(), false);
});

test("health expects first heartbeats only for scheduled optional routines", () => {
  const settings = { ai: false, asaasEnabled: false, asaasConfigured: false, bureau: false, storeWebhooks: false, vision: false, monthlyReports: false };
  assert.equal(health.requiredHeartbeatJobs(settings).size, 0);
  const invalidAsaas = health.requiredHeartbeatJobs({ ...settings, asaasEnabled: true });
  assert.deepEqual([...invalidAsaas], ["asaas_config"]);
  const enabled = health.requiredHeartbeatJobs({ ...settings, ai: true, asaasEnabled: true, asaasConfigured: true, bureau: true, storeWebhooks: true, vision: true, monthlyReports: true });
  const now = Date.parse("2026-11-28T12:10:00Z");
  const problems = health.heartbeatProblems([], now, enabled);
  for (const job of ["analise_ia", "boletos", "repasses", "asaas_webhook_worker", "bureau", "store_webhooks", "vision", "resumos"]) {
    assert.equal(problems.find((problem) => problem.job === job)?.problem, "nunca executou");
  }
  assert.equal(problems.some((item) => item.job === "pix_automatico"), false);
  const old = ["bureau", "store_webhooks", "boletos", "pix_automatico", "resumos"].map(job => ({
    job, last_run_at: "2026-11-28T10:00:00Z", last_ok_at: "2026-11-28T10:00:00Z", last_error: null, details: {},
  }));
  assert.ok(old.every(beat => !health.heartbeatProblems(old, now, health.requiredHeartbeatJobs(settings)).some(item => item.job === beat.job)));
  assert.equal(health.heartbeatProblems(old, now, enabled).find(item => item.job === "pix_automatico")?.problem, "atrasado");
  const paused = health.heartbeatProblems([...old, { job: "cron_pause", details: { paused: true } }], now, enabled);
  assert.deepEqual(paused.map(item => item.job), ["backup"]);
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

async function runNotifications({ failingRpc, email = true, heartbeatThrows = false, feeRecipients, notificationJobs = [], receipts = [] } = {}) {
  const empty = { data: null, error: null };
  const heartbeats = [];
  const feeLookups = [], feePushes = [], emails = [];
  const finishes = [];
  const feeWarning = { fee_id: "fee-test", store_id: "store-test", store_name: "Unidade de teste", amount_cents: 9990, block_on: "2026-11-26", days_before: 1 };
  const admin = {
    rpc: async (name, args) => {
      if (name === "record_heartbeat") {
        heartbeats.push(args);
        if (heartbeatThrows) throw new Error("test persistence error");
      }
      if (name === "collection_policy_calendar" && name !== failingRpc) return { data: { holidays: [] }, error: null };
      if (name === "claim_due_notification_jobs" && name !== failingRpc) return { data: notificationJobs, error: null };
      if (name === "claim_payment_receipts" && name !== failingRpc) return { data: receipts, error: null };
      if (name === "finish_notification_job" || name === "finish_payment_receipt") finishes.push(args);
      if (feeRecipients !== undefined && name === "claim_store_fee_warnings") return { data: [feeWarning], error: null };
      if (feeRecipients !== undefined && name === "store_notification_recipients") {
        assert.deepEqual(args, { p_store_id: "store-test", p_kind: "setup_block_warning", p_channel: "email", p_user_ids: ["paused", "enabled"] });
        if (feeRecipients === "error") return { error: { code: "XX000" } };
        return { data: feeRecipients };
      }
      return name === failingRpc ? { data: null, error: { code: "XX000" } } : empty;
    },
    from: (table) => {
      if (table === "message_templates") return { select: async () => empty };
      if (table === "store_fees") {
        const query = { select: () => query, eq: () => query, maybeSingle: async () => empty };
        return query;
      }
      if (table === "user_memberships") {
        const query = { select: () => query, eq: () => query, then: resolve => resolve({ data: [{ user_id: "paused" }, { user_id: "enabled" }] }) };
        return query;
      }
      assert.equal(table, "operational_deliveries");
      const query = { select: () => query, eq: () => query, in: () => query, or: () => query, lte: () => query, order: () => query, limit: async () => empty };
      return query;
    },
    auth: { admin: { getUserById: async userId => {
      feeLookups.push(userId);
      return { data: { user: { email: `${userId}@example.invalid` } } };
    } } },
  };
  const queue = async () => ({ claimed: 0, sent: 0, failed: 0, unknown: 0 });
  const { POST } = loadTs("src/app/api/cron/notificacoes/route.ts", {
    "next/server": { NextResponse: { json: Response.json } },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => admin },
    "@/lib/billing/late-charges": { readCollectionPolicy: () => ({}) },
    "@/lib/bank/asaas": { getBankConfig: () => null },
    "@/lib/push/send": { pushDueReminders: queue, pushFeeBlockWarning: async (_, unit) => { feePushes.push(unit); } },
    "@/lib/bank/store-fee-charge": { issueStoreFeeCharge: async () => {} },
    "@/lib/email/layout": { emailFromText: text => text },
    "@/lib/customer/email": customerEmail,
    "@/lib/messages/templates": { DEFAULT_MESSAGES: { email_paid: { body: "QA" } }, renderCustomerMessageBody: () => "QA" },
    "@/lib/customer/notices": { deliverCustomerNotices: queue },
    "@/lib/messages/collection-contact": { collectionNoticeContact: async () => ({ footer: "Preferências no app" }) },
    "@/lib/contracts/store-terms-pdf-copy": { deliverStoreTermsCopy: async () => "empty" },
    "@/lib/contracts/store-terms-change-notice": loadTs("src/lib/contracts/store-terms-change-notice.ts", { zod: { z } }),
    "@/lib/whatsapp/evolution": { getEvolutionConfigs: async () => [] },
    "@/lib/logger": { logger: { error() {}, warn() {}, info() {} } },
    "@/lib/health": health,
    fetch: async (url, request) => {
      assert.equal(String(url), "https://api.resend.com/emails");
      emails.push(JSON.parse(request.body));
      return { ok: true };
    },
  }, { CRON_SECRET: "test-secret", ...(email ? { RESEND_API_KEY: "test-key", RESEND_FROM_EMAIL: "test@app.test" } : {}) });
  const response = await POST(new Request("https://app.test/api/cron/notificacoes", { method: "POST", headers: { authorization: "Bearer test-secret" } }));
  assert.equal(heartbeats.length, 1);
  return { response, body: await response.json(), heartbeat: heartbeats[0], emails, feeLookups, feePushes, finishes };
}

test("email payment reminders and receipts skip the retired addresses without calling their provider", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2026-11-25T15:00:00Z") });
  const { emails, finishes } = await runNotifications({
    notificationJobs: [{ job_id: "reminder-qa", channel: "email", customer_email: "sem-email+00000000000@cliente.invalid" }],
    receipts: [{ receipt_id: "receipt-qa", channel: "email", customer_email: null, customer_name: "Cliente QA" }],
  });
  assert.deepEqual(emails, []);
  assert.deepEqual(finishes.map(row => [row.p_job_id ?? row.p_receipt_id, row.p_success, row.p_error_code]), [
    ["reminder-qa", false, "email_unavailable"], ["receipt-qa", false, "email_unavailable"],
  ]);
});

test("fee warning e-mail only resolves allowed recipients while push stays independent", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2026-11-25T15:00:00Z") });
  for (const recipients of [["enabled"], [], "error"]) {
    const { emails, feeLookups, feePushes } = await runNotifications({ feeRecipients: recipients });
    assert.deepEqual(feePushes, ["store-test"]);
    assert.deepEqual(feeLookups, recipients === "error" ? [] : recipients);
    assert.deepEqual(emails.map(email => email.to), recipients.length === 1 ? [["enabled@example.invalid"]] : []);
  }
});

test("isolated notification routine failures reach the result, heartbeat and HTTP status", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2026-11-25T15:00:00Z") });
  const cases = {
    generate_monthly_fees: "fees_failed",
    expire_operational_deliveries: "expire_deliveries_failed",
    notify_lgpd_due: "lgpd_due_failed",
    expire_operator_alerts: "expire_operator_alerts_failed",
    cancel_due_channel_jobs: "cancel_due_channel_jobs_failed",
    notify_scheduled_announcements: "scheduled_announcements_failed",
    notify_expiring_approvals: "expiring_approvals_failed",
    notify_due_tasks: "due_tasks_failed",
    expire_cpf_restrictions: "cpf_restrictions_failed",
    notify_expiring_preapprovals: "expiring_preapprovals_failed",
    notify_idle_store_onboarding: "idle_store_onboarding_failed",
    close_due_promises: "close_promises_failed",
    notify_broken_promises: "broken_promises_failed",
    claim_promise_deliveries: "promise_reminders_claim_failed",
    collection_policy_calendar: "collection_calendar_failed",
    schedule_overdue_reminders: "overdue_reminders_failed",
    claim_due_notification_jobs: "claim_failed",
    claim_store_terms_change_notice: "store_terms_change_notice_failed",
  };
  for (const [failingRpc, expectedError] of Object.entries(cases)) {
    await t.test(failingRpc, async () => {
      const { response, body, heartbeat } = await runNotifications({ failingRpc });
      assert.equal(response.status, 503);
      assert.equal(body.failed, 1);
      assert.equal(heartbeat.p_ok, false);
      assert.equal(heartbeat.p_details.failed, 1);
      assert.ok(heartbeat.p_error.split(",").includes(expectedError));
    });
  }
});

test("notification cron preserves the result for an intentionally unconfigured channel", async () => {
  const { response, body, heartbeat } = await runNotifications({ email: false });
  assert.equal(response.status, 200);
  assert.equal(body.note, "no_channel_available");
  assert.equal(body.failed, 0);
  assert.equal(heartbeat.p_error, "no_channel_available");
});

test("notification cron returns 503 when it cannot persist its heartbeat", async () => {
  for (const options of [{ failingRpc: "record_heartbeat" }, { heartbeatThrows: true, email: false }]) {
    const { response, body } = await runNotifications(options);
    assert.equal(response.status, 503);
    assert.equal(body.error, "heartbeat_persistence_failed");
    assert.equal(body.failed, 1);
  }
});
