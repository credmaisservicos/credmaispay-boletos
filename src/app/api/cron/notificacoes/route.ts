import { sendCustomerMessageDelivery, sendDeliveryEmail } from "@/lib/messages/delivery";
import { beginOperationalDelivery, finishOperationalDelivery, type DeliveryClaim } from "@/lib/messages/operational";
import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { lateChargesCents, percentText, readCollectionPolicy, type CollectionPolicy } from "@/lib/billing/late-charges";
import { logger } from "@/lib/logger";
import { pushDueReminders } from "@/lib/push/send";
import { deliverCustomerNotices } from "@/lib/customer/notices";
import { DEFAULT_MESSAGES, renderMessage, type MessageKey, type MessageTemplate, type MessageValues } from "@/lib/messages/templates";
import { getConnectionState, getEvolutionConfigs, sendTextWithFallback, toWhatsAppNumber } from "@/lib/whatsapp/evolution";
import { emailFromText, emailLayout } from "@/lib/email/layout";
import { getBankConfig } from "@/lib/bank/asaas";
import { issueStoreFeeCharge } from "@/lib/bank/store-fee-charge";
import { pushFeeBlockWarning } from "@/lib/push/send";
import { CHAT_ATTACHMENT_PATH } from "@/lib/application-chat-files.mjs";
import { notificationHeartbeatError } from "@/lib/health";

type NotificationJob = {
  job_id: string;
  channel: "email" | "whatsapp";
  customer_email: string;
  customer_phone: string;
  customer_name: string;
  due_on: string;
  amount_cents: number;
  /** Null when the installment has no boleto (reminder sent with the Pix payment link only). */
  boleto_url: string | null;
  digitable_line: string | null;
  protocol: string;
  reminder_kind: string;
  /** Payment link token (Pix without login), created by the database for this message; null without the bank Pix. */
  pay_token: string | null;
};

function safeSecretMatch(received: string | null, expected: string) {
  if (!received) return false;
  const left = Buffer.from(received);
  const right = Buffer.from(expected);
  return left.length === right.length && timingSafeEqual(left, right);
}


function formatDate(input: string) {
  return new Intl.DateTimeFormat("pt-BR", { dateStyle: "long", timeZone: "UTC" }).format(new Date(`${input}T12:00:00Z`));
}

const brazilToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
let policy: CollectionPolicy = readCollectionPolicy(null);
let templates: Record<MessageKey, MessageTemplate> = { ...DEFAULT_MESSAGES };

const money = (cents: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(cents / 100);

/** Template for the job: reminder up to the due date, overdue after it. */
let overdueDays: number[] = [3, 7];

/** Overdue stage from the reminder kind (overdue_N): 1st, 2nd or 3rd+ day of the overdue schedule. */
function templateKey(job: NotificationJob, channel: "email" | "whatsapp"): MessageKey {
  if (job.due_on >= brazilToday()) return `${channel}_reminder`;
  const days = Number(job.reminder_kind.replace(/^overdue_/, ""));
  const stage = overdueDays.indexOf(days);
  // Stage texts are used when saved by an admin, or by default for the 2nd and 3rd+ reminders.
  if (stage === 1) return `${channel}_overdue_2`;
  if (stage >= 2) return `${channel}_overdue_3`;
  return `${channel}_overdue`;
}

const brazilHour = () => Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/Sao_Paulo", hour: "numeric", hourCycle: "h23" }).format(new Date()));
const storeBase = () => process.env.STORE_HOST ? `https://${process.env.STORE_HOST}` : "";
type PayLinks = { boleto: string | null; pay: string | null };

/** Ways to pay in the message: the registered boleto (HTTPS only) and/or the Pix payment link. One is required. */
function linksFor(job: NotificationJob): PayLinks {
  const boleto = job.boleto_url && new URL(job.boleto_url).protocol === "https:" ? job.boleto_url : null;
  const pay = job.pay_token && storeBase() ? `${storeBase()}/pagar/${job.pay_token}` : null;
  if (!boleto && !pay) throw new Error(job.boleto_url ? "invalid_boleto_url" : "no_payment_link");
  return { boleto, pay };
}

/** Pix link line added when the text (default or custom) does not place {{link_pix}} itself. */
function withPixLine(body: string, links: PayLinks) {
  return links.boleto && links.pay && !body.includes(links.pay) ? `${body}\n\nPrefere Pix? Pague sem login: ${links.pay}` : body;
}

function messageFor(job: NotificationJob, channel: "email" | "whatsapp", links: PayLinks) {
  const key = templateKey(job, channel);
  const late = lateChargesCents(job.amount_cents, job.due_on, brazilToday(), policy);
  const values: MessageValues = {
    nome: job.customer_name.split(" ")[0] || "cliente",
    valor: money(job.amount_cents),
    vencimento: formatDate(job.due_on),
    valor_atualizado: money(job.amount_cents + Math.max(late, 0)),
    encargos: lateSentence(job),
    link: links.boleto ?? links.pay ?? "",
    link_pix: links.pay ?? "",
    linha_digitavel: job.digitable_line ?? "",
    protocolo: job.protocol,
  };
  const template = templates[key];
  return { subject: template.subject ? renderMessage(template.subject, values) : "", body: renderMessage(template.body, values) };
}

/** Late reminders show the policy and the amount updated to today (fine + interest). */
function lateSentence(job: NotificationJob) {
  const late = lateChargesCents(job.amount_cents, job.due_on, brazilToday(), policy);
  if (late <= 0) return "";
  return `Após o vencimento incidem multa de ${percentText(policy.lateFeeBps)} e juros de ${percentText(policy.lateInterestMonthlyBps)} ao mês. Valor atualizado hoje: ${money(job.amount_cents + late)}.`;
}

async function deliverEmail(job: NotificationJob) {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM_EMAIL;
  if (!apiKey || !from) throw new Error("resend_not_configured");
  const links = linksFor(job);
  const message = messageFor(job, "email", links);
  const overdue = job.reminder_kind.startsWith("overdue");
  // The boleto stays the button when there is one; otherwise the Pix payment link is.
  const link = links.boleto ? new URL(links.boleto).toString() : links.pay!;
  const blocks = message.body.split(/\n{2,}/).filter((block) => block.trim() !== link && block.trim() !== links.pay);
  const body = withPixLine(blocks.join("\n\n"), links);
  const finalHtml = links.boleto
    ? emailFromText(`${body}\n\n${link}`, { title: overdue ? "Parcela em aberto" : "Lembrete de pagamento", buttonLabel: "Abrir boleto", tone: overdue ? "warn" : "brand", note: "Pague somente pelo boleto enviado pela CredMaisPay. Se já pagou, desconsidere." })
    : emailFromText(`${body}\n\n${link}`, { title: overdue ? "Parcela em aberto" : "Lembrete de pagamento", buttonLabel: "Pagar com Pix", tone: overdue ? "warn" : "brand", note: "Pague somente pelo link enviado pela CredMaisPay. O link vale por 7 dias. Se já pagou, desconsidere." });
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    signal: AbortSignal.timeout(15_000),
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", "Idempotency-Key": `credmaispay-${job.job_id}` },
    body: JSON.stringify({
      from,
      to: [job.customer_email],
      subject: message.subject.slice(0, 200) || "Lembrete de boleto CredMaisPay",
      html: finalHtml,
    }),
  });
  const payload = await response.json().catch(() => ({})) as { id?: string };
  if (!response.ok) throw new Error(`resend_http_${response.status}`);
  return payload.id ?? null;
}

async function deliverWhatsApp(job: NotificationJob) {
  const senders = await getEvolutionConfigs();
  if (!senders.length) throw new Error("evolution_not_configured");
  const links = linksFor(job);
  const message = withPixLine(messageFor(job, "whatsapp", links).body, links);
  const number = toWhatsAppNumber(job.customer_phone);
  if (!number) throw new Error("whatsapp_invalid_number");
  const status = await sendTextWithFallback(number, message, senders);
  if (status !== "accepted") throw new Error(status === "unknown" ? "delivery_result_unknown" : "whatsapp_unavailable");
  return null;
}

export async function POST(request: Request) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) return NextResponse.json({ error: "not_configured" }, { status: 503 });
  if (!safeSecretMatch(request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? null, cronSecret)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const admin = createSupabaseAdminClient();
  if (!admin) return NextResponse.json({ error: "database_admin_not_configured" }, { status: 503 });
  // Every routine RPC that fails is named in the heartbeat and turns the run unhealthy (503); the next run retries it.
  const failedRoutines: string[] = [];
  const routine = (name: string, failure: unknown) => { if (failure) failedRoutines.push(name); };
  const { error: expiredDeliveryError } = await admin.rpc("expire_operational_deliveries");
  routine("expire_deliveries", expiredDeliveryError); if (expiredDeliveryError) logger.error({ code: expiredDeliveryError.code }, "Failed to expire operational delivery claims");
  // Store setup and monthly fees (idempotent), independent of the notification channels.
  const { error: feeError } = await admin.rpc("generate_monthly_fees");
  if (feeError) logger.error({ code: feeError.code }, "Failed to generate store fees");
  // Bank Pix available: reminders carry the payment link and installments without a boleto are reminded too.
  const pixAvailable = Boolean(getBankConfig()) && Boolean(process.env.STORE_HOST);
  const daytime = brazilHour() >= 8 && brazilHour() < 20;
  if (daytime) await sendFeeBlockWarnings(admin);
  // LGPD requests near or past the legal deadline alert operator admins once a day.
  const { error: lgpdError } = await admin.rpc("notify_lgpd_due");
  routine("lgpd_due", lgpdError); if (lgpdError) logger.error({ code: lgpdError.code }, "Failed to notify due LGPD requests");
  await Promise.all([removeOrphanUploads(admin), removeOrphanCustomerAttachments(admin), removeOrphanSupportAttachments(admin)]);
  await removeOrphanChatAttachments(admin);

  // WhatsApp is optional: only used while a sender is connected. Offline, due WhatsApp reminders
  // are cancelled and operator alerts expire, so connecting later never sends a burst of old messages.
  const senders = await getEvolutionConfigs();
  let whatsappState = senders.length ? "close" : "not_configured";
  for (const sender of senders) {
    try {
      const state = await getConnectionState(sender);
      if (state === "open") { whatsappState = "open"; break; }
    } catch { whatsappState = "unreachable"; }
  }
  const whatsappOnline = whatsappState === "open";
  if (whatsappOnline) {
    await admin.rpc("expire_operator_alerts", { p_max_age: "2 hours" });
    await sendOperatorAlerts(admin);
  } else if (whatsappState !== "unreachable") {
    // Confirmed offline (or not configured). A transient failure to reach Evolution changes nothing.
    await admin.rpc("expire_operator_alerts", { p_max_age: "0 seconds" });
    await admin.rpc("cancel_due_channel_jobs", { p_channel: "whatsapp", p_reason: "whatsapp_offline" });
  }

  const { data: settings } = await admin.from("platform_settings").select("late_fee_bps, late_interest_monthly_bps, overdue_reminder_days").eq("singleton", true).maybeSingle();
  overdueDays = ((settings?.overdue_reminder_days ?? [3, 7]) as number[]).map(Number);
  policy = readCollectionPolicy(settings);
  // Custom templates saved by an admin replace the defaults key by key.
  const { data: customTemplates } = await admin.from("message_templates").select("key, subject, body");
  templates = { ...DEFAULT_MESSAGES };
  for (const row of (customTemplates ?? []) as { key: MessageKey; subject: string | null; body: string }[]) {
    if (row.key in templates) templates[row.key] = { subject: row.subject, body: row.body };
  }
  // Broken promises (operators are told once per promise).
  const { error: scheduledError } = await admin.rpc("notify_scheduled_announcements");
  routine("scheduled_announcements", scheduledError); if (scheduledError) logger.warn({ code: scheduledError.code }, "Failed to publish scheduled announcements");
  await sendContractReminders(admin);
  await sendMonthlyReports(admin);
  let duePush = { claimed: 0, sent: 0, failed: 0, unknown: 0 };
  let customerNotices = { claimed: 0, sent: 0, failed: 0, unknown: 0 };
  // Web Push to customers (due in 3 days and today), independent of the e-mail/WhatsApp reminders.
  try { duePush = await pushDueReminders(admin); } catch (caught) { duePush.failed = 1; logger.warn({ code: caught instanceof Error ? caught.message.slice(0, 80) : "push_failed" }, "Failed to send due pushes"); }
  // Customer notices (pre-approval granted, referral qualified or rewarded): push and the pre-approval WhatsApp.
  try { customerNotices = await deliverCustomerNotices(admin); } catch (caught) { customerNotices.failed = 1; logger.warn({ code: caught instanceof Error ? caught.message.slice(0, 80) : "notice_failed" }, "Failed to send customer notices"); }
  const customerQueueFailures = duePush.failed + duePush.unknown + customerNotices.failed + customerNotices.unknown;
  const { error: approvalError } = await admin.rpc("notify_expiring_approvals");
  routine("expiring_approvals", approvalError); if (approvalError) logger.warn({ code: approvalError.code }, "Failed to notify expiring approvals");
  const { error: taskError } = await admin.rpc("notify_due_tasks");
  routine("due_tasks", taskError); if (taskError) logger.warn({ code: taskError.code }, "Failed to notify due tasks");
  const { error: restrictionError } = await admin.rpc("expire_cpf_restrictions");
  routine("cpf_restrictions", restrictionError); if (restrictionError) logger.warn({ code: restrictionError.code }, "Failed to expire temporary CPF restrictions");
  const { error: preapprovalError } = await admin.rpc("notify_expiring_preapprovals");
  routine("expiring_preapprovals", preapprovalError); if (preapprovalError) logger.warn({ code: preapprovalError.code }, "Failed to notify expiring preapprovals");
  // Promises: a promised day that is over becomes broken or kept, then operators are told about the broken ones.
  const { error: closeError } = await admin.rpc("close_due_promises");
  routine("close_promises", closeError); if (closeError) logger.error({ code: closeError.code }, "Failed to close due promises");
  const { error: promiseError } = await admin.rpc("notify_broken_promises");
  routine("broken_promises", promiseError); if (promiseError) logger.error({ code: promiseError.code }, "Failed to check broken promises");
  let overdueRemindersFailed = false;
  let promiseReminderClaimFailed = false;
  if (daytime) promiseReminderClaimFailed = !(await sendPromiseReminders(admin, pixAvailable));
  let routineFailureCount = Number(overdueRemindersFailed) + Number(promiseReminderClaimFailed) + failedRoutines.length;
  const channels: Array<"email" | "whatsapp"> = [];
  if (process.env.RESEND_API_KEY && process.env.RESEND_FROM_EMAIL) channels.push("email");
  if (whatsappOnline) channels.push("whatsapp");
  if (!channels.length) {
    const heartbeatError = notificationHeartbeatError({ channelCount: 0, failed: customerQueueFailures, feeFailed: Boolean(feeError), overdueRemindersFailed, promiseReminderClaimFailed, failedRoutines });
    await admin.rpc("record_heartbeat", { p_job: "notificacoes", p_ok: false, p_error: heartbeatError, p_details: { channels: 0, available_channels: [], claimed: 0, sent: duePush.sent + customerNotices.sent, failed: customerQueueFailures + routineFailureCount, due_push: duePush, customer_notices: customerNotices, fee_generation_failed: Boolean(feeError), overdue_reminders_failed: overdueRemindersFailed, promise_reminders_claim_failed: promiseReminderClaimFailed, failed_routines: failedRoutines } });
    return NextResponse.json({ claimed: 0, sent: duePush.sent + customerNotices.sent, failed: customerQueueFailures + routineFailureCount, due_push: duePush, customer_notices: customerNotices, failed_routines: failedRoutines, note: "no_channel_available" }, { status: failedRoutines.length ? 503 : 200 });
  }
  // Late reminders (3 and 7 days after the due date) are scheduled here, then claimed with the rest.
  const { error: scheduleError } = await admin.rpc("schedule_overdue_reminders", { p_pix: pixAvailable });
  overdueRemindersFailed = Boolean(scheduleError);
  routineFailureCount = Number(overdueRemindersFailed) + Number(promiseReminderClaimFailed) + failedRoutines.length;
  if (scheduleError) logger.error({ code: scheduleError.code }, "Failed to schedule overdue reminders");
  const { data, error } = await admin.rpc("claim_due_notification_jobs", { p_channels: channels, p_limit: 25, p_pix: pixAvailable });
  if (error) {
    logger.error({ code: error.code }, "Failed to claim notification jobs");
    const heartbeatError = [notificationHeartbeatError({ channelCount: channels.length, failed: 0, feeFailed: Boolean(feeError), overdueRemindersFailed, promiseReminderClaimFailed, failedRoutines }), "claim_failed"].filter(Boolean).join(",");
    await admin.rpc("record_heartbeat", { p_job: "notificacoes", p_ok: false, p_error: heartbeatError, p_details: { channels: channels.length, available_channels: channels, claimed: 0, sent: 0, failed: 1 + routineFailureCount, fee_generation_failed: Boolean(feeError), overdue_reminders_failed: overdueRemindersFailed, promise_reminders_claim_failed: promiseReminderClaimFailed } });
    return NextResponse.json({ error: "claim_failed" }, { status: 500 });
  }

  const jobs = (data ?? []) as NotificationJob[];
  const outcomes = await Promise.all(jobs.map(async (job) => {
    try {
      const providerId = job.channel === "email" ? await deliverEmail(job) : await deliverWhatsApp(job);
      const { error: finishError } = await admin.rpc("finish_notification_job", {
        p_job_id: job.job_id, p_success: true, p_provider_message_id: providerId, p_error_code: null,
      });
      if (finishError) throw new Error("notification_state_update_failed");
      return "sent" as const;
    } catch (error) {
      const code = error instanceof Error ? error.message.slice(0, 100) : "provider_error";
      logger.warn({ channel: job.channel, code }, "Notification delivery failed");
      const { error: finishError } = await admin.rpc("finish_notification_job", {
        p_job_id: job.job_id, p_success: false, p_provider_message_id: null, p_error_code: code,
      });
      if (finishError) logger.error({ code: finishError.code }, "Failed to update notification state");
      return "failed" as const;
    }
  }));

  const receipts = await sendPaymentReceipts(admin, channels);
  const sent = outcomes.filter((outcome) => outcome === "sent").length + receipts.sent;
  const failed = outcomes.filter((outcome) => outcome === "failed").length + receipts.failed + customerQueueFailures + routineFailureCount;
  const heartbeatError = notificationHeartbeatError({ channelCount: channels.length, failed, feeFailed: Boolean(feeError), overdueRemindersFailed, promiseReminderClaimFailed, failedRoutines });
  await admin.rpc("record_heartbeat", { p_job: "notificacoes", p_ok: !heartbeatError, p_error: heartbeatError, p_details: {
    channels: channels.length, available_channels: channels, claimed: jobs.length, sent, failed,
    due_push: duePush, customer_notices: customerNotices,
    receipts_claimed: receipts.claimed, receipts_sent: receipts.sent, receipts_failed: receipts.failed, fee_generation_failed: Boolean(feeError),
    overdue_reminders_failed: overdueRemindersFailed, promise_reminders_claim_failed: promiseReminderClaimFailed, failed_routines: failedRoutines,
  } });
  return NextResponse.json({ claimed: jobs.length, sent: sent + duePush.sent + customerNotices.sent, failed, due_push: duePush, customer_notices: customerNotices, receipts_claimed: receipts.claimed, failed_routines: failedRoutines }, { status: failedRoutines.length ? 503 : 200 });
}

type Receipt = { receipt_id: string; channel: "email" | "whatsapp"; customer_email: string; customer_phone: string; customer_name: string; amount_cents: number; paid_amount_cents: number | null; label: string; protocol: string };

/** "Payment received" messages (queued by the database when an installment is paid). */
async function sendPaymentReceipts(admin: NonNullable<ReturnType<typeof createSupabaseAdminClient>>, channels: Array<"email" | "whatsapp">) {
  const { data, error } = await admin.rpc("claim_payment_receipts", { p_channels: channels, p_limit: 25 });
  if (error) { logger.error({ code: error.code }, "Failed to claim payment receipts"); return { claimed: 0, sent: 0, failed: 1 }; }
  const rows = (data ?? []) as Receipt[];
  let sent = 0, failed = 0;
  for (const receipt of rows) {
    const values: MessageValues = {
      nome: receipt.customer_name.split(" ")[0] || "cliente", valor: money(Number(receipt.paid_amount_cents ?? receipt.amount_cents)), vencimento: "", valor_atualizado: "",
      encargos: "", link: "", linha_digitavel: "", protocolo: receipt.protocol, parcela: receipt.label,
    };
    const template = templates[`${receipt.channel}_paid` as MessageKey];
    let errorCode: string | null = null;
    try {
      if (receipt.channel === "email") {
        const apiKey = process.env.RESEND_API_KEY, from = process.env.RESEND_FROM_EMAIL;
        if (!apiKey || !from || !receipt.customer_email) throw new Error("email_unavailable");
        const body = renderMessage(template.body, values);
        const response = await fetch("https://api.resend.com/emails", {
          method: "POST", signal: AbortSignal.timeout(15_000),
          headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", "Idempotency-Key": `credmaispay-receipt-${receipt.receipt_id}` },
          body: JSON.stringify({ from, to: [receipt.customer_email], subject: renderMessage(template.subject ?? "Pagamento recebido", values).slice(0, 200),
            html: emailFromText(body, { title: "Pagamento recebido", tone: "good", note: "Guarde este e-mail como comprovante do recebimento." }) }),
        });
        if (!response.ok) throw new Error(`resend_http_${response.status}`);
      } else {
        const number = toWhatsAppNumber(receipt.customer_phone);
        if (!number || await sendTextWithFallback(number, renderMessage(template.body, values)) !== "accepted") throw new Error("whatsapp_unavailable");
      }
      sent += 1;
    } catch (caught) {
      errorCode = caught instanceof Error ? caught.message.slice(0, 100) : "send_failed";
    }
    const { error: finishError } = await admin.rpc("finish_payment_receipt", { p_receipt_id: receipt.receipt_id, p_success: !errorCode, p_error_code: errorCode });
    if (errorCode || finishError) {
      failed += 1;
      logger.warn({ channel: receipt.channel, code: errorCode ?? finishError?.code ?? "receipt_state_update_failed" }, "Payment receipt delivery failed");
    }
  }
  return { claimed: rows.length, sent, failed };
}

type PromiseReminder = { contact_id: string; sale_id: string; customer_name: string; phone: string | null; email: string | null; protocol: string; open_cents: number; pay_token: string | null };

/** On the promised day: reminds the customer (contacts already without opt-outs) with the Pix payment link. */
async function sendPromiseReminders(admin: NonNullable<ReturnType<typeof createSupabaseAdminClient>>, pix: boolean): Promise<boolean> {
  const { data, error } = await admin.rpc("claim_promise_deliveries", { p_limit: 50, p_pix: pix });
  if (error) { logger.warn({ code: error.code }, "Failed to claim promise reminders"); return false; }
  for (const claim of (data ?? []) as DeliveryClaim<PromiseReminder>[]) {
    if (!await beginOperationalDelivery(admin, claim)) continue;
    const row = claim.payload;
    const link = row.pay_token && storeBase() ? `${storeBase()}/pagar/${row.pay_token}` : `${storeBase()}/cliente`;
    const text = `Olá, ${row.customer_name.split(" ")[0] || "cliente"}! Hoje é o dia combinado com a CredMaisPay para o pagamento da sua compra (protocolo ${row.protocol}). Valor em aberto hoje: ${money(Number(row.open_cents))}.

${row.pay_token ? "Pague por Pix, sem login:" : "Pague pelo app do cliente:"}

${link}

Se já pagou, desconsidere.`;
    const result = await sendCustomerMessageDelivery({ phone: row.phone, email: row.email, whatsappText: text, emailSubject: "Hoje é o dia combinado para o pagamento", emailText: text, emailTitle: "Pagamento combinado para hoje", emailButton: row.pay_token ? "Pagar com Pix" : "Abrir o app", emailTone: "warn", idempotencyKey: `credmaispay-delivery-${claim.delivery_id}` });
    await finishOperationalDelivery(admin, claim, result);
  }
  return true;
}

type FeeWarning = { fee_id: string; store_id: string; store_name: string; amount_cents: number; block_on: string; days_before: number };

/** Setup fee 5 and 1 day before the block: Pix ready (store-fee-charge), push and e-mail to the store admins. */
async function sendFeeBlockWarnings(admin: NonNullable<ReturnType<typeof createSupabaseAdminClient>>) {
  const { data, error } = await admin.rpc("claim_store_fee_warnings");
  if (error) { logger.warn({ code: error.code }, "Failed to claim store fee warnings"); return; }
  const apiKey = process.env.RESEND_API_KEY, from = process.env.RESEND_FROM_EMAIL;
  for (const row of (data ?? []) as FeeWarning[]) {
    // The worker reads the fee with the service role (cron); the charge is attached the same way as from the panel.
    await issueStoreFeeCharge(admin, row.fee_id);
    const { data: fee } = await admin.from("store_fees").select("pix_copy_paste, charge_expires_at").eq("id", row.fee_id).maybeSingle();
    const pix = fee?.pix_copy_paste && fee.charge_expires_at && Date.parse(fee.charge_expires_at) > Date.now() ? String(fee.pix_copy_paste) : null;
    const when = Number(row.days_before) === 1 ? "amanhã" : `em ${row.days_before} dias`;
    const day = row.block_on.split("-").reverse().join("/");
    await pushFeeBlockWarning(admin, row.store_id, `Loja será bloqueada ${when}`, `Setup de ${money(Number(row.amount_cents))} em aberto. Pague antes de ${day} para não bloquear.`);
    if (!apiKey || !from) continue;
    const { data: members } = await admin.from("user_memberships").select("user_id").eq("store_id", row.store_id).eq("role", "store_admin").eq("active", true);
    const to = (await Promise.all((members ?? []).map(async (member) => (await admin.auth.admin.getUserById(member.user_id)).data.user?.email))).filter((email): email is string => Boolean(email));
    if (!to.length) continue;
    const text = `O setup do sistema da ${row.store_name}, de ${money(Number(row.amount_cents))}, está em aberto. Sem o pagamento, a loja será bloqueada ${when} (${day}): ficam só Mensalidade e Minha conta, sem novos clientes, propostas e vendas.

${pix ? "Pague agora pelo Pix copia e cola abaixo. A baixa e o desbloqueio são automáticos." : "Gere o Pix em Mensalidade. A baixa e o desbloqueio são automáticos."}

${storeBase()}/loja/mensalidade`;
    await fetch("https://api.resend.com/emails", {
      method: "POST", signal: AbortSignal.timeout(15_000),
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", "Idempotency-Key": `credmaispay-bloqueio-${row.fee_id}-${row.days_before}` },
      body: JSON.stringify({ from, to, subject: `CredMaisPay: a loja será bloqueada ${when}`, html: emailFromText(text, { title: "Setup em aberto", buttonLabel: "Abrir Mensalidade", tone: "warn", code: pix ?? undefined }) }),
    }).catch(() => null);
  }
}

/** Deletes uploads never registered as documents (abandoned or duplicated submissions, older than a day). */
async function removeOrphanUploads(admin: NonNullable<ReturnType<typeof createSupabaseAdminClient>>) {
  // Retention first: documents of refused/cancelled applications older than 90 days lose their rows, so the files below become orphans.
  const { data: purged, error: purgeError } = await admin.rpc("purge_expired_application_documents", { p_limit: 200 });
  if (purgeError) logger.error({ code: purgeError.code }, "Failed to apply the document retention");
  else if (Number(purged) > 0) logger.info({ count: Number(purged) }, "Document retention removed expired document records");
  const { data, error } = await admin.rpc("orphan_document_objects", { p_limit: 100 });
  if (error) { logger.error({ code: error.code }, "Failed to list orphan uploads"); return; }
  const names = ((data ?? []) as { object_name: string }[]).map((row) => row.object_name);
  if (!names.length) return;
  const { error: removeError } = await admin.storage.from("application-documents").remove(names);
  if (removeError) logger.error({ count: names.length }, "Failed to remove orphan uploads");
  else logger.info({ count: names.length }, "Removed orphan uploads");
}

const CUSTOMER_ATTACHMENT_PATH = /^(?:requests\/[0-9a-f-]{36}\/|[0-9]{11}\/)[0-9a-f-]{36}\.(png|jpg|pdf)$/i;

/** Removes only old customer attachments that were never registered to a request. */
async function removeOrphanCustomerAttachments(admin: NonNullable<ReturnType<typeof createSupabaseAdminClient>>) {
  const { data, error } = await admin.rpc("orphan_customer_attachment_objects", { p_limit: 100 });
  if (error) { logger.error({ code: error.code }, "Failed to list orphan customer attachments"); return; }
  const rows = (data ?? []) as { object_name: string }[];
  const names = rows.map((row) => row.object_name).filter((name) => CUSTOMER_ATTACHMENT_PATH.test(name));
  if (names.length !== rows.length) logger.warn({ invalid: rows.length - names.length }, "Ignored invalid orphan customer attachment paths");
  if (!names.length) return;
  const { error: removeError } = await admin.storage.from("customer-attachments").remove(names);
  if (removeError) logger.error({ count: names.length }, "Failed to remove orphan customer attachments");
  else logger.info({ count: names.length }, "Removed orphan customer attachments");
}

const SUPPORT_ATTACHMENT_PATH = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\.(png|jpg|pdf)$/i;

/** Removes support files older than a day that were never registered to a ticket (or whose ticket is gone). */
async function removeOrphanSupportAttachments(admin: NonNullable<ReturnType<typeof createSupabaseAdminClient>>) {
  const { data, error } = await admin.rpc("orphan_support_attachment_objects", { p_limit: 100 });
  // Before the migration the function does not exist: log and keep the rest of the cron running.
  if (error) { logger.error({ code: error.code }, "Failed to list orphan support attachments"); return; }
  const rows = (data ?? []) as { object_name: string }[];
  const names = rows.map((row) => row.object_name).filter((name) => SUPPORT_ATTACHMENT_PATH.test(name));
  if (names.length !== rows.length) logger.warn({ invalid: rows.length - names.length }, "Ignored invalid orphan support attachment paths");
  if (!names.length) return;
  const { error: removeError } = await admin.storage.from("support-attachments").remove(names);
  if (removeError) logger.error({ count: names.length }, "Failed to remove orphan support attachments");
  else logger.info({ count: names.length }, "Removed orphan support attachments");
}

/** Removes application chat files older than an hour that were never registered to a message. */
async function removeOrphanChatAttachments(admin: NonNullable<ReturnType<typeof createSupabaseAdminClient>>) {
  const { data, error } = await admin.rpc("orphan_application_chat_objects", { p_limit: 100 });
  // Before the migration the function does not exist: log and keep the rest of the cron running.
  if (error) { logger.error({ code: error.code }, "Failed to list orphan chat attachments"); return; }
  const rows = (data ?? []) as { object_name: string }[];
  const names = rows.map((row) => row.object_name).filter((name) => CHAT_ATTACHMENT_PATH.test(name));
  if (names.length !== rows.length) logger.warn({ invalid: rows.length - names.length }, "Ignored invalid orphan chat attachment paths");
  if (!names.length) return;
  const { error: removeError } = await admin.storage.from("application-chat").remove(names);
  if (removeError) logger.error({ count: names.length }, "Failed to remove orphan chat attachments");
  else logger.info({ count: names.length }, "Removed orphan chat attachments");
}

type OperatorAlert = {
  alert_id: string; application_id: string; protocol: string; store_name: string; customer_first_name: string;
  sale_amount_cents: number; installment_count: number; customer_waiting: boolean; resubmitted: boolean;
};

/** Sends queued operator alerts. Without WhatsApp or alert phones configured, alerts stay pending. */
async function sendOperatorAlerts(admin: NonNullable<ReturnType<typeof createSupabaseAdminClient>>) {
  const configs = await getEvolutionConfigs();
  if (!configs.length) return;
  const { data: phonesRaw, error: phonesError } = await admin.rpc("operator_alert_phones");
  if (phonesError) return logger.error({ code: phonesError.code }, "Failed to read operator alert phones");
  const phones = String(phonesRaw ?? "").split(",").map((value) => toWhatsAppNumber(value)).filter((value): value is string => Boolean(value));
  if (!phones.length) return;
  const { data, error } = await admin.rpc("claim_operator_alerts", { p_limit: 10 });
  if (error) return logger.error({ code: error.code }, "Failed to claim operator alerts");
  const adminHost = process.env.ADMIN_HOST;
  for (const alert of (data ?? []) as OperatorAlert[]) {
    const amount = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(Number(alert.sale_amount_cents) / 100);
    const text = [
      `${alert.resubmitted ? "Solicitação reenviada" : "Nova solicitação"} - CredMaisPay`,
      `Loja: ${alert.store_name}`,
      `Protocolo: ${alert.protocol}`,
      `Cliente: ${alert.customer_first_name} · ${amount} em ${alert.installment_count}x`,
      alert.customer_waiting ? "Cliente aguardando na loja." : "",
      adminHost ? `Analisar: https://${adminHost}/operador/solicitacoes/${alert.application_id}` : "",
    ].filter(Boolean).join("\n");
    let sent = false;
    let errorCode: string | null = null;
    for (const phone of phones) {
      const result = await sendTextWithFallback(phone, text, configs);
      if (result === "accepted") sent = true;
      else errorCode = result === "unknown" ? "whatsapp_delivery_unknown" : "whatsapp_send_failed";
    }
    const { error: finishError } = await admin.rpc("finish_operator_alert", { p_alert_id: alert.alert_id, p_sent: sent, p_error_code: errorCode });
    if (finishError) logger.error({ code: finishError.code }, "Failed to update operator alert");
  }
}

/** Reminds customers with a contract waiting for acceptance (max. 3, every 2 days), respecting opt-outs. */
async function sendContractReminders(admin: NonNullable<ReturnType<typeof createSupabaseAdminClient>>) {
  const { data, error } = await admin.rpc("claim_contract_deliveries", { p_limit: 50 });
  if (error) { logger.warn({ code: error.code }, "Failed to claim contract reminders"); return; }
  const base = process.env.STORE_HOST ? `https://${process.env.STORE_HOST}` : "";
  for (const claim of (data ?? []) as DeliveryClaim<{ sale_id: string; name: string; phone: string | null; email: string | null; store_name: string; protocol: string }>[]) {
    if (!await beginOperationalDelivery(admin, claim)) continue;
    const row = claim.payload;
    const text = `Olá, ${row.name.split(" ")[0]}! O contrato da sua compra na ${row.store_name} (protocolo ${row.protocol}) está esperando o seu aceite. Leva menos de um minuto:

${base}/cliente

Entre com o seu CPF e um código. Dúvidas? Fale com a CredMaisPay pelo app.`;
    const result = await sendCustomerMessageDelivery({ phone: row.phone, email: row.email, whatsappText: text, emailSubject: "Seu contrato está esperando o aceite", emailText: text, emailTitle: "Aceite o seu contrato", emailButton: "Abrir o app", idempotencyKey: `credmaispay-delivery-${claim.delivery_id}` });
    await finishOperationalDelivery(admin, claim, result);
  }
}

/** On the first days of a month: e-mails each store and the operators a summary of the previous month (once). */
async function sendMonthlyReports(admin: NonNullable<ReturnType<typeof createSupabaseAdminClient>>) {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
  const [year, month] = today.slice(0, 7).split("-").map(Number);
  const previous = month === 1 ? `${year - 1}-12-01` : `${year}-${String(month - 1).padStart(2, "0")}-01`;
  if (Number(today.slice(8, 10)) <= 3) {
    const { error } = await admin.rpc("ensure_monthly_deliveries", { p_month: previous });
    if (error) logger.warn({ code: error.code }, "Failed to materialize monthly report intents");
  }
  const months = new Map<string, Set<string>>();
  const { data: retries, error } = await admin.from("operational_deliveries").select("scope, report_month")
    .eq("kind", "monthly").in("status", ["pending", "failed"]).or("status.eq.pending,attempts.lt.5")
    .lte("retry_after", new Date().toISOString()).order("retry_after").limit(200);
  if (error) logger.warn({ code: error.code }, "Failed to read monthly report retries");
  for (const row of retries ?? []) {
    if (!row.report_month || !row.scope) continue;
    const scopes = months.get(row.report_month) ?? new Set<string>();
    scopes.add(row.scope); months.set(row.report_month, scopes);
  }
  for (const [reportMonth, scopes] of months) await sendMonthlyReportMonth(admin, reportMonth, scopes);
}

async function sendMonthlyReportMonth(admin: NonNullable<ReturnType<typeof createSupabaseAdminClient>>, previous: string, scopes: Set<string>) {
  const label = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${previous}T12:00:00Z`));
  const money = (cents: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(Number(cents) / 100);
  const base = process.env.STORE_HOST ? `https://${process.env.STORE_HOST}` : "";
  const send = async (claim: DeliveryClaim<unknown>, to: string[], subject: string, html: string) => {
    if (!await beginOperationalDelivery(admin, claim)) return;
    const email = to.length ? await sendDeliveryEmail({ to, subject, html, idempotencyKey: `credmaispay-delivery-${claim.delivery_id}` }) : "skipped";
    await finishOperationalDelivery(admin, claim, { whatsapp: "skipped", email });
  };
  const claim = async (scope: string) => {
    const { data, error } = await admin.rpc("claim_monthly_delivery", { p_scope: scope, p_month: previous });
    if (error) logger.warn({ code: error.code }, "Failed to reserve monthly report");
    return ((data ?? []) as DeliveryClaim<unknown>[])[0];
  };
  const emailsOf = async (role: string, storeId?: string) => {
    let query = admin.from("user_memberships").select("user_id").eq("role", role).eq("active", true);
    if (storeId) query = query.eq("store_id", storeId);
    const { data, error } = await query;
    if (error) throw new Error("report_memberships_unavailable");
    return [...new Set((await Promise.all((data ?? []).map(async (row) => {
      const { data, error } = await admin.auth.admin.getUserById(row.user_id);
      if (error) throw new Error("report_recipient_unavailable");
      return data.user?.email;
    }))).filter((email): email is string => Boolean(email) && !/^qa-.*@example\.com$/.test(email!)))].sort();
  };
  const claimedOperator = scopes.has("operator") ? await claim("operator") : null;
  const { data: stores, error: storesError } = await admin.from("stores").select("id, name").eq("active", true).not("slug", "like", "loja-teste-qa-%");
  if (storesError) {
    logger.warn({ code: storesError.code }, "Failed to read monthly report stores");
    if (claimedOperator) await finishOperationalDelivery(admin, claimedOperator, { whatsapp: "skipped", email: "failed" });
    return;
  }
  const totals = { submitted: 0, approved: 0, sales: 0, sales_cents: 0, payouts_cents: 0, forms: 0 };
  let totalsComplete = true;
  for (const store of stores ?? []) {
    const claimed = scopes.has(`store:${store.id}`) ? await claim(`store:${store.id}`) : null;
    const { data: summary } = await admin.rpc("store_month_summary", { p_store_id: store.id, p_month: previous });
    const row = summary as typeof totals | null;
    if (!row) {
      totalsComplete = false;
      if (claimed) await finishOperationalDelivery(admin, claimed, { whatsapp: "skipped", email: "failed" });
      continue;
    }
    for (const key of Object.keys(totals) as (keyof typeof totals)[]) totals[key] += Number(row[key] ?? 0);
    if (!claimed) continue;
    const html = emailLayout({ title: `Resumo de ${label}`, paragraphs: [`Veja como foi o crediário da ${store.name} no mês.`], rows: [["Fichas online", String(row.forms)], ["Solicitações enviadas", String(row.submitted)], ["Aprovadas", String(row.approved)], ["Vendas", `${row.sales} · ${money(row.sales_cents)}`], ["Repasses gerados", money(row.payouts_cents)]], button: { label: "Abrir o painel da loja", url: `${base}/loja/relatorios` } });
    let to: string[];
    try { to = await emailsOf("store_admin", store.id); }
    catch { await finishOperationalDelivery(admin, claimed, { whatsapp: "skipped", email: "failed" }); continue; }
    await send(claimed, to, `CredMaisPay: resumo de ${label}`, html);
  }
  if (claimedOperator) {
    if (!totalsComplete) { await finishOperationalDelivery(admin, claimedOperator, { whatsapp: "skipped", email: "failed" }); return; }
    const adminBase = process.env.ADMIN_HOST ? `https://${process.env.ADMIN_HOST}` : "";
    const html = emailLayout({ title: `Operação em ${label}`, paragraphs: ["Resumo de todas as lojas no mês. O fechamento completo está no painel."], rows: [["Fichas online", String(totals.forms)], ["Solicitações", String(totals.submitted)], ["Aprovadas", String(totals.approved)], ["Vendas", `${totals.sales} · ${money(totals.sales_cents)}`], ["Repasses gerados", money(totals.payouts_cents)]], button: { label: "Abrir o fechamento", url: `${adminBase}/operador/fechamento?mes=${previous.slice(0, 7)}` } });
    let to: string[];
    try { to = await emailsOf("operator"); }
    catch { await finishOperationalDelivery(admin, claimedOperator, { whatsapp: "skipped", email: "failed" }); return; }
    await send(claimedOperator, to, `CredMaisPay: fechamento de ${label}`, html);
  }
}
