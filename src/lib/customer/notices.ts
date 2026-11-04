import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { logger } from "@/lib/logger";
import { sendCustomerMessage } from "@/lib/messages/welcome";
import { sendPush } from "@/lib/push/send";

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
    body: "A CredMaisPay vai entrar em contato para dar o seu benefício.", url: "/cliente/indique",
  };
  return { title: "Benefício da indicação concedido", body: `Obrigado por indicar ${friend}! O seu benefício foi registrado.`, url: "/cliente/indique" };
}

/**
 * Cron: sends the queued notices (each claimed once by the database). Push when the customer has a device and no
 * full contact pause; the pre-approval also goes by WhatsApp when the database returns a phone (no opt-out).
 * Only in the daytime (Brazil); at night the notices wait in the queue.
 */
export async function deliverCustomerNotices(admin: SupabaseClient) {
  const hour = Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/Sao_Paulo", hour: "numeric", hourCycle: "h23" }).format(new Date()));
  if (hour < 8 || hour >= 21) return;
  const { data, error } = await admin.rpc("claim_customer_notices", { p_limit: 100 });
  if (error) { logger.warn({ code: error.code }, "Failed to claim customer notices"); return; }
  const base = process.env.STORE_HOST ? `https://${process.env.STORE_HOST}` : (process.env.APP_URL ?? "").replace(/\/+$/, "");
  for (const row of (data ?? []) as { id: string; cpf: string; kind: CustomerNotice["kind"]; details: Record<string, unknown>; push: boolean; first_name: string | null; whatsapp_phone: string | null }[]) {
    const text = noticeText(row.kind, row.details);
    if (row.push) await sendPush({ area: "customer", customerCpf: row.cpf, title: text.title, body: text.body, url: text.url });
    if (row.kind === "preapproval" && row.whatsapp_phone && base) {
      const name = row.first_name && row.first_name !== "Titular" ? `, ${row.first_name}` : "";
      await sendCustomerMessage({
        phone: row.whatsapp_phone, email: null, emailSubject: "", emailText: "", idempotencyKey: `credmaispay-preaprovado-${row.id}`,
        whatsappText: `Olá${name}! A CredMaisPay liberou até ${money(row.details.amount_cents)} pré-aprovado para você comprar no crediário das lojas parceiras, válido até ${day(row.details.valid_until)}.\n\nAbra o app e mostre o cartão "Mostre na loja" no caixa: ${base}/cliente\n\nA compra ainda passa pela análise da CredMaisPay. Para não receber mensagens, ajuste em Segurança no app.`,
      });
    }
  }
}
