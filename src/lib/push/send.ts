import "server-only";
import webpush, { type WebPushError } from "web-push";
import { operatorCan } from "@/lib/operator/permissions";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { logger } from "@/lib/logger";
import { storeCan, type StoreCapability } from "@/lib/store/permissions";
import type { StorePushNoticeKind } from "@/lib/store/notification-preferences";
import { notificationHref } from "@/lib/ui/notifications";
import { installmentActivityHref } from "@/app/cliente/(app)/navigation.mjs";

/** VAPID public key for the browser, or null when Web Push is not configured (the feature is then hidden). */
export function vapidPublicKey() {
  return process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY ? process.env.VAPID_PUBLIC_KEY : null;
}

export type PushMessage = (
  | { area: "store"; userIds: string[]; storeId: string; noticeKind: StorePushNoticeKind; customerCpf?: never }
  | { area: "operator"; userIds: string[]; storeId?: never; noticeKind?: never; customerCpf?: never }
  | { area: "customer"; customerCpf: string; userIds?: never; storeId?: never; noticeKind?: never }
) & {
  title: string;
  body: string;
  /** Path on the same host as the subscribed app (opened by the service worker). */
  url: string;
};

type PushResult = { sent: number; failed: number; unknown: number; retryable: number };

/** A push that may have reached any device is never repeated as a whole. */
export function pushDeliveryState(result: PushResult): "sent" | "retry" | "failed" | "unknown" {
  if (result.unknown || (result.sent && (result.failed || result.retryable))) return "unknown";
  if (result.sent) return "sent";
  if (result.retryable) return "retry";
  return "failed";
}

/**
 * Sends a push to the subscriptions matching the recipients chosen by the server. Never throws: a no-op without
 * VAPID keys; expired subscriptions (404/410) are removed and other failures counted.
 */
export async function sendPush({ area, userIds, storeId, noticeKind, customerCpf, title, body, url }: PushMessage) {
  const publicKey = vapidPublicKey();
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  // A recipient filter is required, so a push never goes to every device of an area.
  if (!publicKey || !privateKey || (!userIds?.length && !customerCpf)) return { sent: 0, failed: 0, unknown: 0, retryable: 0 };
  const admin = createSupabaseAdminClient();
  if (!admin) return { sent: 0, failed: 0, unknown: 0, retryable: 0 };
  let recipients = userIds;
  if (area === "store") {
    const { data, error } = await admin.rpc("store_notification_recipients", { p_store_id: storeId, p_kind: noticeKind, p_channel: "push", p_user_ids: userIds });
    if (error) { logger.warn({ code: error.code }, "Failed to read store push preferences"); return { sent: 0, failed: 0, unknown: 1, retryable: 0 }; }
    if (!data?.length) return { sent: 0, failed: 0, unknown: 0, retryable: 0 };
    recipients = data;
  }
  let query = admin.from("push_subscriptions").select("id, endpoint, p256dh, auth, failures").eq("area", area);
  if (recipients?.length) query = query.in("user_id", recipients);
  if (storeId) query = query.eq("store_id", storeId);
  if (customerCpf) query = query.eq("customer_cpf", customerCpf);
  const { data, error } = await query;
  if (error) { logger.warn({ code: error.code }, "Failed to read push subscriptions"); return { sent: 0, failed: 0, unknown: 1, retryable: 0 }; }
  const vapidDetails = { subject: process.env.VAPID_SUBJECT || "mailto:contato@sejacredmais.com", publicKey, privateKey };
  const payload = JSON.stringify({ title, body, url });
  const results = await Promise.all((data ?? []).map(async (row) => {
    try {
      await webpush.sendNotification({ endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } }, payload, { vapidDetails, TTL: 12 * 3600, timeout: 10_000 });
      await admin.from("push_subscriptions").update({ last_success_at: new Date().toISOString(), failures: 0 }).eq("id", row.id);
      return "sent" as const;
    } catch (caught) {
      const status = (caught as WebPushError).statusCode;
      if (status === 404 || status === 410) await admin.from("push_subscriptions").delete().eq("id", row.id);
      else await admin.from("push_subscriptions").update({ failures: row.failures + 1 }).eq("id", row.id);
      if (status === 429) return "retry" as const;
      if (status && [400, 401, 403, 404, 405, 410, 413, 415, 422].includes(status)) return "failed" as const;
      return "unknown" as const;
    }
  }));
  return {
    sent: results.filter((result) => result === "sent").length,
    failed: results.filter((result) => result === "failed").length,
    unknown: results.filter((result) => result === "unknown").length,
    retryable: results.filter((result) => result === "retry").length,
  };
}

type Admin = NonNullable<ReturnType<typeof createSupabaseAdminClient>>;

/** Operator: new (or resubmitted) request in the queue, to every active operator who decides credit. */
export async function pushNewApplication(applicationId: string) {
  const admin = createSupabaseAdminClient();
  if (!admin || !vapidPublicKey()) return;
  const { data: application } = await admin.from("applications").select("status, protocol, customer_waiting, stores(name)").eq("id", applicationId).maybeSingle();
  if (application?.status !== "submitted") return;
  const { data: operators } = await admin.from("user_memberships").select("user_id, operator_role").eq("role", "operator").eq("active", true);
  const userIds = (operators ?? []).filter((row) => operatorCan(row.operator_role, "credit")).map((row) => row.user_id);
  const store = (application.stores as unknown as { name: string } | null)?.name ?? "Loja";
  await sendPush({
    area: "operator", userIds, url: `/operador/solicitacoes/${applicationId}`,
    title: application.customer_waiting ? "Cliente esperando na loja" : "Nova solicitação",
    body: `${store} · protocolo ${application.protocol}`,
  });
}

const DECISION_TITLES = { approved: "Solicitação aprovada", rejected: "Solicitação recusada", needs_information: "Solicitação com pendência" };

/** Store: decision registered. Staff only get it when the store lets staff see every request, or they created it. */
export async function pushDecision(applicationId: string, action: keyof typeof DECISION_TITLES) {
  const admin = createSupabaseAdminClient();
  if (!admin || !vapidPublicKey()) return;
  const { data: application } = await admin.from("applications").select("store_id, created_by, protocol, stores(staff_sees_own_only)").eq("id", applicationId).maybeSingle();
  if (!application) return;
  const ownOnly = (application.stores as unknown as { staff_sees_own_only: boolean } | null)?.staff_sees_own_only ?? false;
  const userIds = await storeUserIds(admin, application.store_id, ownOnly ? application.created_by : null, "propostas_ler");
  await sendPush({
    area: "store", storeId: application.store_id, userIds, noticeKind: `credit_${action}`, url: notificationHref({ event_type: `application.${action}`, application_id: applicationId, href: null, details: null }, "store"),
    title: DECISION_TITLES[action], body: `Protocolo ${application.protocol}. Toque para ver.`,
  });
}

async function storeUserIds(admin: Admin, storeId: string, onlyStaff: string | null, capability?: StoreCapability) {
  const { data } = await admin.from("user_memberships").select("user_id, role, staff_profile, staff_permissions").eq("store_id", storeId).eq("active", true).in("role", ["store_admin", "store_staff"]);
  return (data ?? [])
    .filter((row) => row.role === "store_admin" || !onlyStaff || row.user_id === onlyStaff)
    .filter((row) => !capability || storeCan({ ...row, staff_permissions: row.staff_permissions as Record<string, unknown> | null }, capability))
    .map((row) => row.user_id);
}

const money = (cents: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(Number(cents) / 100);

/** Store: payouts sent to the store's account (notices claimed once by the database), from the payouts cron. */
export async function pushPayoutNotices(admin: Admin) {
  const { data, error } = await admin.rpc("claim_payout_notices", { p_limit: 50 });
  if (error) { logger.warn({ code: error.code }, "Failed to claim payout notices"); return 0; }
  if (!vapidPublicKey()) return 0;
  let sent = 0;
  for (const row of (data ?? []) as { store_id: string; amount_cents: number; payout_count: number }[]) {
    const userIds = await storeUserIds(admin, row.store_id, null, "repasses_ler");
    const result = await sendPush({
      area: "store", storeId: row.store_id, userIds, noticeKind: "payout_completed", url: `/unidades/antecipacao-enviada?${new URLSearchParams({ unidade: row.store_id })}`,
      title: "Antecipação enviada", body: `${money(row.amount_cents)} enviados para a conta da loja${Number(row.payout_count) > 1 ? ` (${row.payout_count} transferências)` : ""}.`,
    });
    sent += result.sent;
  }
  return sent;
}

/** Store admins: setup fee close to blocking the store (warning claimed once by the database). */
export async function pushFeeBlockWarning(admin: Admin, storeId: string, title: string, body: string) {
  if (!vapidPublicKey()) return;
  const { data } = await admin.from("user_memberships").select("user_id").eq("store_id", storeId).eq("active", true).eq("role", "store_admin");
  await sendPush({ area: "store", storeId, userIds: (data ?? []).map((row) => row.user_id), noticeKind: "setup_block_warning", url: "/loja/mensalidade", title, body });
}

const DUE_REMINDER_TITLES: Record<string, string> = {
  due_today: "Sua parcela vence hoje", due_1: "Sua parcela vence amanhã",
  due_3: "Sua parcela vence em 3 dias", due_7: "Sua parcela vence em 7 dias",
};
// The cron wrapper has a 210-second hard timeout; reminders are delivered sequentially,
// so keep the claimed batch comfortably below that window even when pushes time out.
const DUE_REMINDER_BATCH_SIZE = 10;

/** Customer: one advance reminder at the chosen lead time and one on the due date, claimed by the reminder cron. */
export async function pushDueReminders(admin: Admin) {
  // Avoid overnight polling. The claim also checks the collection calendar in Brasília.
  const hour = Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/Sao_Paulo", hour: "numeric", hourCycle: "h23" }).format(new Date()));
  const empty = { claimed: 0, sent: 0, failed: 0, unknown: 0 };
  if (!vapidPublicKey() || hour < 8 || hour >= 20) return empty;
  const { data, error } = await admin.rpc("claim_push_due_reminder_jobs", { p_limit: DUE_REMINDER_BATCH_SIZE });
  if (error) { logger.warn({ code: error.code }, "Failed to claim push due reminders"); return { ...empty, failed: 1 }; }
  const claimed = (data ?? []) as { installment_id: string; cpf: string; kind: string; amount_cents: number; store_name: string }[];
  const lookup = claimed.length ? await admin.from("installments").select("id, sale_id, installment_number").in("id", claimed.map((row) => row.installment_id)) : null;
  const installments = new Map((lookup?.data ?? []).map((row) => [row.id, row]));
  const stats = { claimed: 0, sent: 0, failed: 0, unknown: 0 };
  for (const row of claimed) {
    stats.claimed += 1;
    const installment = installments.get(row.installment_id);
    const result = await sendPush({
      area: "customer", customerCpf: row.cpf, url: installment ? installmentActivityHref(installment.sale_id, installment.installment_number) : "/cliente/pagamentos",
      title: DUE_REMINDER_TITLES[row.kind] ?? "Sua parcela está perto de vencer",
      body: `${money(row.amount_cents)} · ${row.store_name}. Pague pelo app.`,
    });
    const outcome = pushDeliveryState(result);
    const { data: finished, error: finishError } = await admin.rpc("finish_push_due_reminder", {
      p_installment_id: row.installment_id, p_kind: row.kind, p_outcome: outcome,
      p_error: outcome === "sent" ? null : `push_${outcome}`,
    });
    if (finishError || finished !== true) {
      logger.error({ code: finishError?.code ?? "claim_not_owned" }, "Failed to persist push reminder outcome");
      stats.unknown += 1;
    } else if (outcome === "sent") stats.sent += 1;
    else if (outcome === "unknown") stats.unknown += 1;
    else stats.failed += 1;
  }
  return stats;
}
