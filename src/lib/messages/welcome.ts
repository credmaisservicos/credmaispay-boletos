import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { logger } from "@/lib/logger";
import { DEFAULT_MESSAGES, renderMessage, type MessageKey, type MessageValues } from "@/lib/messages/templates";
import { sendCustomerMessageDelivery, type ChannelDelivery, type CustomerMessage } from "@/lib/messages/delivery";

/** Sends a WhatsApp (if the instance is online) and an e-mail to the customer. Failures never throw. */
export async function sendCustomerMessage(message: CustomerMessage) {
  const result = await sendCustomerMessageDelivery(message);
  return { whatsapp: result.whatsapp === "accepted", email: result.email === "accepted" };
}

/** The store chooses one registered contact. Payments stay in the portal after acceptance. */
export async function sendSaleLinks(client: SupabaseClient, saleId: string, link: string, portalBase: string, channel: "whatsapp" | "email"): Promise<ChannelDelivery> {
  try {
    const { data: sale } = await client.from("sales").select("application_id, store_id").eq("id", saleId).maybeSingle();
    const { data: application } = sale ? await client.from("applications").select("customer_id, protocol").eq("id", sale.application_id).maybeSingle() : { data: null };
    const [{ data: customer }, { data: store }, { data: custom }] = await Promise.all([
      application ? client.from("customers").select("full_name, phone, email").eq("id", application.customer_id).maybeSingle() : Promise.resolve({ data: null }),
      sale ? client.from("stores").select("name").eq("id", sale.store_id).maybeSingle() : Promise.resolve({ data: null }),
      client.from("message_templates").select("key, subject, body").in("key", ["email_welcome", "whatsapp_welcome"]),
    ]);
    if (!customer) return "failed";
    const template = (key: MessageKey) => ((custom ?? []) as { key: string; subject: string | null; body: string }[]).find((row) => row.key === key) ?? DEFAULT_MESSAGES[key];
    const values: MessageValues = {
      nome: customer.full_name.split(" ")[0] || "cliente", valor: "", vencimento: "", valor_atualizado: "", encargos: "", link: "", linha_digitavel: "",
      protocolo: application?.protocol ?? "", loja: store?.name ?? "a loja", link_cliente: link, link_app: `${portalBase}/cliente`,
    };
    const email = template("email_welcome"), whatsapp = template("whatsapp_welcome");
    const withLink = (text: string) => text.includes(link) ? text : `${text}\n\n${link}`;
    const result = await sendCustomerMessageDelivery({
      phone: channel === "whatsapp" ? customer.phone : null, email: channel === "email" ? customer.email : null,
      idempotencyKey: `credmaispay-sale-links-${saleId}-${channel}-${Date.now()}`,
      whatsappText: withLink(renderMessage(whatsapp.body, values)), emailSubject: renderMessage(email.subject ?? "Seu contrato CredMaisPay", values), emailText: withLink(renderMessage(email.body, values)),
      emailTitle: "Sua compra foi aprovada", emailButton: "Abrir contrato", emailTone: "good",
    });
    return result[channel];
  } catch {
    logger.warn({ saleId, channel }, "Contract link message could not be confirmed");
    return "unknown";
  }
}
