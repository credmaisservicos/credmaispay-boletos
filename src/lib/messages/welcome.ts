import "server-only";
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { logger } from "@/lib/logger";
import { DEFAULT_MESSAGES, renderCustomerMessageBody, renderMessage, type MessageKey, type MessageValues } from "@/lib/messages/templates";
import { sendCustomerMessageDelivery, type ChannelDelivery, type CustomerMessage } from "@/lib/messages/delivery";
import { beginOperationalDelivery, finishOperationalDelivery } from "@/lib/messages/operational";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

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
    const destination = channel === "whatsapp" ? customer.phone : customer.email;
    if (!destination) return "skipped";
    const token = new URL(link).pathname.split("/").at(-1);
    if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) return "failed";
    const tokenHash = createHash("sha256").update(token).digest("hex");
    const { data: claim, error } = await client.rpc("claim_sale_link_delivery", { p_sale_id: saleId, p_channel: channel, p_token_hash: tokenHash });
    if (error || !claim) return "failed";
    if (claim.status === "sent") return "accepted";
    if (claim.status === "failed" || claim.status === "closed" || claim.status === "cancelled") return "failed";
    if (claim.status !== "reserved" || !claim.delivery_id || !claim.delivery_token) return "unknown";
    const admin = createSupabaseAdminClient();
    if (!admin || !await beginOperationalDelivery(admin, claim)) return "unknown";
    const result = await sendCustomerMessageDelivery({
      phone: channel === "whatsapp" ? destination : null, email: channel === "email" ? destination : null,
      idempotencyKey: `credmaispay-sale-links-${saleId}-${channel}-${claim.delivery_id}`,
      whatsappText: renderCustomerMessageBody("whatsapp_welcome", whatsapp.body, values), emailSubject: renderMessage(email.subject ?? "Seu contrato CredMaisPay", values), emailText: renderCustomerMessageBody("email_welcome", email.body, values),
      emailTitle: "Sua compra foi aprovada", emailButton: "Abrir contrato", emailTone: "good",
    });
    await finishOperationalDelivery(admin, claim, result);
    return result[channel];
  } catch {
    logger.warn({ saleId, channel }, "Contract link message could not be confirmed");
    return "unknown";
  }
}
