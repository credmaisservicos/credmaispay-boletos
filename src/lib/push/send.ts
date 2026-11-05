import "server-only";
import webpush, { type WebPushError } from "web-push";
import { operatorCan } from "@/lib/operator/permissions";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { logger } from "@/lib/logger";

/** VAPID public key for the browser, or null when Web Push is not configured (the feature is then hidden). */
export function vapidPublicKey() {
  return process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY ? process.env.VAPID_PUBLIC_KEY : null;
}

export type PushMessage = {
  area: "store" | "operator" | "customer";
  userIds?: string[];
  storeId?: string;
  customerCpf?: string;
  title: string;
  body: string;
  /** Path on the same host as the subscribed app (opened by the service worker). */
  url: string;
};

/**
 * Sends a push to the subscriptions matching the recipients chosen by the server. Never throws: a no-op without
 * VAPID keys; expired subscriptions (404/410) are removed and other failures counted.
 */
export async function sendPush({ area, userIds, storeId, customerCpf, title, body, url }: PushMessage) {
  const publicKey = vapidPublicKey();
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  // A recipient filter is required, so a push never goes to every device of an area.
  if (!publicKey || !privateKey || (!userIds?.length && !customerCpf)) return { sent: 0, failed: 0 };
  const admin = createSupabaseAdminClient();
  if (!admin) return { sent: 0, failed: 0 };
  let query = admin.from("push_subscriptions").select("id, endpoint, p256dh, auth, failures").eq("area", area);
  if (userIds?.length) query = query.in("user_id", userIds);
  if (storeId) query = query.eq("store_id", storeId);
  if (customerCpf) query = query.eq("customer_cpf", customerCpf);
  const { data, error } = await query;
  if (error) { logger.warn({ code: error.code }, "Failed to read push subscriptions"); return { sent: 0, failed: 0 }; }
  const vapidDetails = { subject: process.env.VAPID_SUBJECT || "mailto:contato@sejacredmais.com", publicKey, privateKey };
  const payload = JSON.stringify({ title, body, url });
  const results = await Promise.all((data ?? []).map(async (row) => {
    try {
      await webpush.sendNotification({ endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } }, payload, { vapidDetails, TTL: 12 * 3600, timeout: 10_000 });
      await admin.from("push_subscriptions").update({ last_success_at: new Date().toISOString(), failures: 0 }).eq("id", row.id);
      return true;
    } catch (caught) {
      const status = (caught as WebPushError).statusCode;
      if (status === 404 || status === 410) await admin.from("push_subscriptions").delete().eq("id", row.id);
      else await admin.from("push_subscriptions").update({ failures: row.failures + 1 }).eq("id", row.id);
      return false;
    }
  }));
  const sent = results.filter(Boolean).length;
  return { sent, failed: results.length - sent };
}

type Admin = NonNullable<ReturnType<typeof createSupabaseAdminClient>>;

/** Operator: new (or resubmitted) request in the queue, to every active operator who decides credit. */
export async function pushNewApplication(applicationId: string) {
  const admin = createSupabaseAdminClient();
  if (!admin || !vapidPublicKey()) return;
  const { data: application } = await admin.from("applications").select("status, protocol, customer_waiting, stores(name)").eq("id", applicationId).maybeSingle();
  if (application?.status !== "submitted") return;
  const { data: operators } = await admin.from("user_memberships").select("user_id, operator_role").eq("role", "operator").eq("active", true);
  const userIds = (operators ?? []).filter((row) => operatorCan(row.operator_role ?? "admin", "credit")).map((row) => row.user_id);
  const store = (application.stores as unknown as { name: string } | null)?.name ?? "Loja";
  await sendPush({
    area: "operator", userIds, url: `/operador/solicitacoes/${applicationId}`,
    title: application.customer_waiting ? "Cliente esperando na loja" : "Nova solicitação",
    body: `${store} · protocolo ${application.protocol}`,
  });
}

const DECISION_TITLES: Record<string, string> = { approved: "Solicitação aprovada", rejected: "Solicitação recusada", needs_information: "Solicitação com pendência" };

/** Store: decision registered. Staff only get it when the store lets staff see every request, or they created it. */
export async function pushDecision(applicationId: string, action: string) {
  const admin = createSupabaseAdminClient();
  if (!admin || !vapidPublicKey()) return;
  const { data: application } = await admin.from("applications").select("store_id, created_by, protocol, stores(staff_sees_own_only)").eq("id", applicationId).maybeSingle();
  if (!application) return;
  const ownOnly = (application.stores as unknown as { staff_sees_own_only: boolean } | null)?.staff_sees_own_only ?? false;
  const userIds = await storeUserIds(admin, application.store_id, ownOnly ? application.created_by : null);
  await sendPush({
    area: "store", storeId: application.store_id, userIds, url: `/loja/solicitacoes/${applicationId}`,
    title: DECISION_TITLES[action] ?? "Solicitação analisada", body: `Protocolo ${application.protocol}. Toque para ver.`,
  });
}

async function storeUserIds(admin: Admin, storeId: string, onlyStaff: string | null) {
  const { data } = await admin.from("user_memberships").select("user_id, role").eq("store_id", storeId).eq("active", true).in("role", ["store_admin", "store_staff"]);
  return (data ?? []).filter((row) => row.role === "store_admin" || !onlyStaff || row.user_id === onlyStaff).map((row) => row.user_id);
}

const money = (cents: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(Number(cents) / 100);

/** Store: payouts sent to the store's account (notices claimed once by the database), from the payouts cron. */
export async function pushPayoutNotices(admin: Admin) {
  const { data, error } = await admin.rpc("claim_payout_notices", { p_limit: 50 });
  if (error) { logger.warn({ code: error.code }, "Failed to claim payout notices"); return 0; }
  if (!vapidPublicKey()) return 0;
  let sent = 0;
  for (const row of (data ?? []) as { store_id: string; amount_cents: number; payout_count: number }[]) {
    const userIds = await storeUserIds(admin, row.store_id, null);
    const result = await sendPush({
      area: "store", storeId: row.store_id, userIds, url: "/loja/repasses",
      title: "Repasse enviado", body: `${money(row.amount_cents)} enviados para a conta da loja${Number(row.payout_count) > 1 ? ` (${row.payout_count} repasses)` : ""}.`,
    });
    sent += result.sent;
  }
  return sent;
}

/** Store admins: setup fee close to blocking the store (warning claimed once by the database). */
export async function pushFeeBlockWarning(admin: Admin, storeId: string, title: string, body: string) {
  if (!vapidPublicKey()) return;
  const { data } = await admin.from("user_memberships").select("user_id").eq("store_id", storeId).eq("active", true).eq("role", "store_admin");
  await sendPush({ area: "store", storeId, userIds: (data ?? []).map((row) => row.user_id), url: "/loja/mensalidade", title, body });
}

const DUE_REMINDER_TITLES: Record<string, string> = {
  due_today: "Sua parcela vence hoje", due_1: "Sua parcela vence amanhã",
  due_3: "Sua parcela vence em 3 dias", due_7: "Sua parcela vence em 7 dias",
};

/** Customer: one advance reminder at the chosen lead time and one on the due date, claimed by the reminder cron. */
export async function pushDueReminders(admin: Admin) {
  // Only in the daytime (Brazil), so "vence hoje" never wakes anyone at midnight.
  const hour = Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/Sao_Paulo", hour: "numeric", hourCycle: "h23" }).format(new Date()));
  if (!vapidPublicKey() || hour < 8 || hour >= 20) return 0;
  const { data, error } = await admin.rpc("claim_push_due_reminders", { p_limit: 200 });
  if (error) { logger.warn({ code: error.code }, "Failed to claim push due reminders"); return 0; }
  let sent = 0;
  for (const row of (data ?? []) as { cpf: string; kind: string; amount_cents: number; store_name: string }[]) {
    const result = await sendPush({
      area: "customer", customerCpf: row.cpf, url: "/cliente/inicio",
      title: DUE_REMINDER_TITLES[row.kind] ?? "Sua parcela está perto de vencer",
      body: `${money(row.amount_cents)} · ${row.store_name}. Pague pelo app.`,
    });
    sent += result.sent;
  }
  return sent;
}
