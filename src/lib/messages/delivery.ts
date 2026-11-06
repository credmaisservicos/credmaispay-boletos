import "server-only";
import { emailFromText, type EmailContent } from "@/lib/email/layout";
import { getConnectionState, getEvolutionConfig, sendText, toWhatsAppNumber } from "@/lib/whatsapp/evolution";

export type ChannelDelivery = "accepted" | "failed" | "unknown" | "skipped";
export type MessageDelivery = { whatsapp: ChannelDelivery; email: ChannelDelivery };
export type CustomerMessage = {
  phone?: string | null; email?: string | null; whatsappText: string; emailSubject: string; emailText: string; idempotencyKey: string;
  emailTitle?: string; emailButton?: string; emailCode?: string; emailNote?: string; emailTone?: EmailContent["tone"];
};

/** Checked globally before looking up a CPF; availability never reveals customer registration. */
export async function customerMessageAvailability() {
  const config = getEvolutionConfig();
  let whatsapp = false;
  if (config) {
    try { whatsapp = await getConnectionState(config) === "open"; } catch { /* Preflight sends nothing. */ }
  }
  return { whatsapp, email: Boolean(process.env.RESEND_API_KEY && process.env.RESEND_FROM_EMAIL) };
}

// Only explicit request rejection is safe to retry. Timeouts and server errors may follow acceptance.
function rejected(status: number) { return [400, 401, 403, 404, 405, 413, 415, 422, 429].includes(status); }

export async function sendDeliveryEmail({ to, subject, html, idempotencyKey }: { to: string[]; subject: string; html: string; idempotencyKey: string }): Promise<ChannelDelivery> {
  const apiKey = process.env.RESEND_API_KEY, from = process.env.RESEND_FROM_EMAIL;
  if (!apiKey || !from || !to.length) return "failed";
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST", signal: AbortSignal.timeout(15_000),
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", "Idempotency-Key": idempotencyKey },
      body: JSON.stringify({ from, to, subject: subject.slice(0, 200), html }),
    });
    return response.ok ? "accepted" : rejected(response.status) ? "failed" : "unknown";
  } catch { return "unknown"; }
}

/** Accepted means the provider accepted the request; it does not prove delivery to the device/inbox. */
export async function sendCustomerMessageDelivery(message: CustomerMessage): Promise<MessageDelivery> {
  const result: MessageDelivery = { whatsapp: "skipped", email: "skipped" };
  const config = getEvolutionConfig(), number = message.phone ? toWhatsAppNumber(message.phone) : null;
  if (message.phone) {
    result.whatsapp = "failed";
    if (config && number) {
      let online = false;
      try { online = await getConnectionState(config) === "open"; } catch { /* No send attempted. */ }
      if (online) {
        try { await sendText(config, number, message.whatsappText); result.whatsapp = "accepted"; }
        catch (error) {
          const status = error instanceof Error ? Number(error.message.match(/^evolution_http_(\d+)$/)?.[1]) : 0;
          result.whatsapp = rejected(status) ? "failed" : "unknown";
        }
      }
    }
  }
  if (message.email) {
    result.email = "failed";
    try {
      const html = emailFromText(message.emailText, { title: message.emailTitle ?? message.emailSubject, buttonLabel: message.emailButton, code: message.emailCode, note: message.emailNote, tone: message.emailTone });
      result.email = await sendDeliveryEmail({ to: [message.email], subject: message.emailSubject, idempotencyKey: message.idempotencyKey, html });
    } catch { /* Content construction failed before the e-mail request. */ }
  }
  return result;
}

export function deliveryOutcome(result: MessageDelivery) {
  if (result.whatsapp === "accepted" || result.email === "accepted") return "sent";
  if (result.whatsapp === "unknown" || result.email === "unknown") return "unknown";
  return "failed";
}
