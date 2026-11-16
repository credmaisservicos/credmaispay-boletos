import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { logger } from "@/lib/logger";
import { DEFAULT_MESSAGES, renderMessage, type MessageKey, type MessageValues } from "@/lib/messages/templates";
import { sendCustomerMessageDelivery, type CustomerMessage, type MessageDelivery } from "@/lib/messages/delivery";

/** Sends a WhatsApp (if the instance is online) and an e-mail to the customer. Failures never throw. */
export async function sendCustomerMessage(message: CustomerMessage) {
  const result = await sendCustomerMessageDelivery(message);
  return { whatsapp: result.whatsapp === "accepted", email: result.email === "accepted" };
}

type WelcomeResult = MessageDelivery & { portalLink: "created" | "failed"; portalToken?: string };

/**
 * After the sale: creates the customer link (session of the store user, RLS + database checks) and
 * sends the welcome message with it. Custom welcome texts are read through the same session only
 * when the user may read them; otherwise the defaults are used.
 */
export async function sendWelcome(client: SupabaseClient, saleId: string, portalBase: string): Promise<WelcomeResult> {
  const { data: token, error } = await client.rpc("create_portal_link", { p_sale_id: saleId });
  if (typeof token !== "string") {
    if (error) logger.warn({ saleId, code: error.code }, "Customer portal link creation failed");
    return { portalLink: "failed", whatsapp: "skipped", email: "skipped" };
  }
  try {
    const delivery = await sendWelcomeText(client, saleId, `${portalBase}/c/${token}`, portalBase, null, `credmaispay-welcome-${saleId}`);
    return { ...delivery, portalLink: "created", portalToken: token };
  } catch (error) {
    logger.warn({ saleId, error: error instanceof Error ? error.message.slice(0, 160) : "unknown" }, "Welcome message preparation failed; preserving portal link");
    return { portalLink: "created", whatsapp: "unknown", email: "unknown", portalToken: token };
  }
}

/**
 * Sale screen: the same welcome template with the contract link (the customer accepts it on the phone) and,
 * when pending, the entry Pix copy-and-paste code appended. The link was created by the caller.
 */
export async function sendSaleLinks(client: SupabaseClient, saleId: string, link: string, portalBase: string, entry: { cents: number; pix: string } | null) {
  const pix = entry ? `Pix da entrada (${new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(entry.cents / 100)}), copia e cola:\n${entry.pix}` : null;
  return sendWelcomeText(client, saleId, link, portalBase, pix, `credmaispay-sale-links-${saleId}-${Date.now()}`);
}

async function sendWelcomeText(client: SupabaseClient, saleId: string, link: string, portalBase: string, extra: string | null, idempotencyKey: string): Promise<MessageDelivery> {
  const { data: sale } = await client.from("sales").select("application_id, store_id").eq("id", saleId).maybeSingle();
  const { data: application } = sale ? await client.from("applications").select("customer_id, protocol").eq("id", sale.application_id).maybeSingle() : { data: null };
  const [{ data: customer }, { data: store }, { data: custom }] = await Promise.all([
    application ? client.from("customers").select("full_name, phone, email").eq("id", application.customer_id).maybeSingle() : Promise.resolve({ data: null }),
    sale ? client.from("stores").select("name").eq("id", sale.store_id).maybeSingle() : Promise.resolve({ data: null }),
    client.from("message_templates").select("key, subject, body").in("key", ["email_welcome", "whatsapp_welcome"]),
  ]);
  if (!customer) return { whatsapp: "failed", email: "failed" };
  const template = (key: MessageKey) => ((custom ?? []) as { key: string; subject: string | null; body: string }[]).find((row) => row.key === key) ?? DEFAULT_MESSAGES[key];
  const values: MessageValues = {
    nome: customer.full_name.split(" ")[0] || "cliente", valor: "", vencimento: "", valor_atualizado: "", encargos: "", link: "", linha_digitavel: "",
    protocolo: application?.protocol ?? "", loja: store?.name ?? "a loja", link_cliente: link, link_app: `${portalBase}/cliente`,
  };
  const email = template("email_welcome"), whatsapp = template("whatsapp_welcome");
  const withExtra = (text: string) => [text, ...(text.includes(link) ? [] : [link]), ...(extra ? [extra] : [])].filter(Boolean).join("\n\n");
  return sendCustomerMessageDelivery({
    phone: customer.phone, email: customer.email, idempotencyKey,
    whatsappText: withExtra(renderMessage(whatsapp.body, values)), emailSubject: renderMessage(email.subject ?? "Seu carnê CredMaisPay", values), emailText: withExtra(renderMessage(email.body, values)),
    emailTitle: "Sua compra foi aprovada", emailButton: "Ver minhas parcelas", emailTone: "good",
  });
}
