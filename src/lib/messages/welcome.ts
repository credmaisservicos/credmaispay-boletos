import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { logger } from "@/lib/logger";
import { DEFAULT_MESSAGES, renderMessage, type MessageKey, type MessageValues } from "@/lib/messages/templates";
import { getConnectionState, getEvolutionConfig, sendText, toWhatsAppNumber } from "@/lib/whatsapp/evolution";

import { emailFromText, type EmailContent } from "@/lib/email/layout";

/** Sends a WhatsApp (if the instance is online) and an e-mail to the customer. Failures never throw. */
export async function sendCustomerMessage({ phone, email, whatsappText, emailSubject, emailText, idempotencyKey, emailTitle, emailButton, emailCode, emailNote, emailTone }: {
  phone?: string | null; email?: string | null; whatsappText: string; emailSubject: string; emailText: string; idempotencyKey: string;
  emailTitle?: string; emailButton?: string; emailCode?: string; emailNote?: string; emailTone?: EmailContent["tone"];
}) {
  const result = { whatsapp: false, email: false };
  const config = getEvolutionConfig();
  const number = phone ? toWhatsAppNumber(phone) : null;
  if (config && number) {
    try {
      if (await getConnectionState(config) === "open") { await sendText(config, number, whatsappText); result.whatsapp = true; }
    } catch { logger.warn({}, "Customer WhatsApp message failed"); }
  }
  const apiKey = process.env.RESEND_API_KEY, from = process.env.RESEND_FROM_EMAIL;
  if (apiKey && from && email) {
    try {
      const html = emailFromText(emailText, { title: emailTitle ?? emailSubject, buttonLabel: emailButton, code: emailCode, note: emailNote, tone: emailTone });
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST", signal: AbortSignal.timeout(15_000),
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", "Idempotency-Key": idempotencyKey },
        body: JSON.stringify({ from, to: [email], subject: emailSubject.slice(0, 200), html }),
      });
      result.email = response.ok;
    } catch { logger.warn({}, "Customer e-mail failed"); }
  }
  return result;
}

/**
 * After the sale: creates the customer link (session of the store user, RLS + database checks) and
 * sends the welcome message with it. Custom welcome texts are read through the same session only
 * when the user may read them; otherwise the defaults are used.
 */
export async function sendWelcome(client: SupabaseClient, saleId: string, portalBase: string) {
  const { data: token } = await client.rpc("create_portal_link", { p_sale_id: saleId });
  if (typeof token !== "string") return { whatsapp: false, email: false };
  return sendWelcomeText(client, saleId, `${portalBase}/c/${token}`, portalBase, null, `credmaispay-welcome-${saleId}`);
}

/**
 * Sale screen: the same welcome template with the contract link (the customer accepts it on the phone) and,
 * when pending, the entry Pix copy-and-paste code appended. The link was created by the caller.
 */
export async function sendSaleLinks(client: SupabaseClient, saleId: string, link: string, portalBase: string, entry: { cents: number; pix: string } | null) {
  const pix = entry ? `Pix da entrada (${new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(entry.cents / 100)}), copia e cola:\n${entry.pix}` : null;
  return sendWelcomeText(client, saleId, link, portalBase, pix, `credmaispay-sale-links-${saleId}-${Date.now()}`);
}

async function sendWelcomeText(client: SupabaseClient, saleId: string, link: string, portalBase: string, extra: string | null, idempotencyKey: string) {
  const { data: sale } = await client.from("sales").select("application_id, store_id").eq("id", saleId).maybeSingle();
  const { data: application } = sale ? await client.from("applications").select("customer_id, protocol").eq("id", sale.application_id).maybeSingle() : { data: null };
  const [{ data: customer }, { data: store }, { data: custom }] = await Promise.all([
    application ? client.from("customers").select("full_name, phone, email").eq("id", application.customer_id).maybeSingle() : Promise.resolve({ data: null }),
    sale ? client.from("stores").select("name").eq("id", sale.store_id).maybeSingle() : Promise.resolve({ data: null }),
    client.from("message_templates").select("key, subject, body").in("key", ["email_welcome", "whatsapp_welcome"]),
  ]);
  if (!customer) return { whatsapp: false, email: false };
  const template = (key: MessageKey) => ((custom ?? []) as { key: string; subject: string | null; body: string }[]).find((row) => row.key === key) ?? DEFAULT_MESSAGES[key];
  const values: MessageValues = {
    nome: customer.full_name.split(" ")[0] || "cliente", valor: "", vencimento: "", valor_atualizado: "", encargos: "", link: "", linha_digitavel: "",
    protocolo: application?.protocol ?? "", loja: store?.name ?? "a loja", link_cliente: link, link_app: `${portalBase}/cliente`,
  };
  const email = template("email_welcome"), whatsapp = template("whatsapp_welcome");
  const withExtra = (text: string) => extra ? `${text}\n\n${extra}` : text;
  return sendCustomerMessage({
    phone: customer.phone, email: customer.email, idempotencyKey,
    whatsappText: withExtra(renderMessage(whatsapp.body, values)), emailSubject: renderMessage(email.subject ?? "Seu carnê CredMaisPay", values), emailText: withExtra(renderMessage(email.body, values)),
    emailTitle: "Sua compra foi aprovada", emailButton: "Ver minhas parcelas", emailTone: "good",
  });
}
