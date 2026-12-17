import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { logger } from "@/lib/logger";
import { sendCustomerMessageDelivery } from "@/lib/messages/delivery";
import { pushDeliveryState, sendPush } from "@/lib/push/send";

/** Notice queued by the database for one customer (pre-approval granted, referral qualified or rewarded). */
export type CustomerNotice = { id: string; kind: "preapproval" | "referral_qualified" | "referral_rewarded"; details: Record<string, unknown>; created_at: string };

const money = (cents: unknown) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(Number(cents) / 100);
const day = (value: unknown) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}/.test(value) ? `${value.slice(8, 10)}/${value.slice(5, 7)}/${value.slice(0, 4)}` : "";

/** Title, text and app path of a notice: the same words in the push and in Avisos. */
export function noticeText(kind: CustomerNotice["kind"], details: Record<string, unknown>) {
  const friend = typeof details.first_name === "string" && details.first_name ? details.first_name : "Seu amigo";
  if (kind === "preapproval") return {
    title: `Você tem ${money(details.amount_cents)} pré-aprovado`,
    body: `Válido até ${day(details.valid_until)} nas lojas parceiras. Mostre o cartão do app na loja; a compra ainda passa pela análise.`,
    url: "/cliente/inicio#pre-aprovado",
  };
  if (kind === "referral_qualified") return {
    title: `${friend} comprou com a sua indicação`,
    body: "A CredCompras vai entrar em contato para dar o seu benefício.", url: "/cliente/indique#minhas-indicacoes",
  };
  return { title: "Benefício da indicação concedido", body: `Obrigado por indicar ${friend}! O seu benefício foi registrado.`, url: "/cliente/indique#minhas-indicacoes" };
}

/**
 * Cron: sends the queued notices (each claimed once by the database). Push when the customer has a device and no
 * full contact pause; the pre-approval also goes by WhatsApp when the database returns a phone (no opt-out).
 * Only in the daytime (Brazil); at night the notices wait in the queue.
 */
export async function deliverCustomerNotices(admin: SupabaseClient) {
  const hour = Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/Sao_Paulo", hour: "numeric", hourCycle: "h23" }).format(new Date()));
  const empty = { claimed: 0, sent: 0, failed: 0, unknown: 0 };
  if (hour < 8 || hour >= 21) return empty;
  const { data, error } = await admin.rpc("claim_customer_notices", { p_limit: 100 });
  if (error) { logger.warn({ code: error.code }, "Failed to claim customer notices"); return { ...empty, failed: 1 }; }
  const base = process.env.STORE_HOST ? `https://${process.env.STORE_HOST}` : (process.env.APP_URL ?? "").replace(/\/+$/, "");
  const stats = { ...empty };
  for (const row of (data ?? []) as { id: string; cpf: string; kind: CustomerNotice["kind"]; details: Record<string, unknown>; push: boolean; first_name: string | null; whatsapp_phone: string | null }[]) {
    const text = noticeText(row.kind, row.details);
    const finish = async (channel: "push" | "whatsapp", outcome: "sent" | "retry" | "failed" | "unknown") => {
      stats.claimed += 1;
      const { data: finished, error: finishError } = await admin.rpc("finish_customer_notice_delivery", {
        p_notice_id: row.id, p_channel: channel, p_outcome: outcome,
        p_error: outcome === "sent" ? null : `${channel}_${outcome}`,
      });
      if (finishError || finished !== true) {
        logger.error({ channel, code: finishError?.code ?? "claim_not_owned" }, "Failed to persist customer notice outcome");
        stats.unknown += 1;
      } else if (outcome === "sent") stats.sent += 1;
      else if (outcome === "unknown") stats.unknown += 1;
      else stats.failed += 1;
    };
    if (row.push) {
      let outcome: "sent" | "retry" | "failed" | "unknown";
      try {
        const result = await sendPush({ area: "customer", customerCpf: row.cpf, title: text.title, body: text.body, url: text.url });
        outcome = pushDeliveryState(result);
      } catch { outcome = "unknown"; }
      await finish("push", outcome);
    }
    if (row.kind === "preapproval" && row.whatsapp_phone) {
      let outcome: "sent" | "retry" | "failed" | "unknown";
      if (!base) outcome = "retry";
      else {
        try {
          const name = row.first_name && row.first_name !== "Titular" ? `, ${row.first_name}` : "";
          const delivery = await sendCustomerMessageDelivery({
            phone: row.whatsapp_phone, email: null, emailSubject: "", emailText: "", idempotencyKey: `credmaispay-preaprovado-${row.id}`,
            whatsappText: `Olá${name}! A CredCompras liberou até ${money(row.details.amount_cents)} pré-aprovado para você comprar no crediário das lojas parceiras, válido até ${day(row.details.valid_until)}.\n\nAbra o app e mostre o cartão "Mostre na loja" no caixa: ${base}/cliente\n\nA compra ainda passa pela análise da CredCompras. Para não receber mensagens, ajuste em Segurança no app.`,
          });
          outcome = delivery.whatsapp === "accepted" ? "sent" : delivery.whatsapp === "unknown" ? "unknown" : "retry";
        } catch { outcome = "unknown"; }
      }
      await finish("whatsapp", outcome);
    }
  }
  return stats;
}
