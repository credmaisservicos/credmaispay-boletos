import "server-only";
import { z } from "zod";

const instanceName = z.string().regex(/^[A-Za-z0-9_-]{1,63}$/);
const messageId = z.string().regex(/^[A-Za-z0-9._:-]{1,160}$/);
const jid = z.string().regex(/^55[0-9]{10,11}@s\.whatsapp\.net$/);
const context = z.object({ stanzaId: messageId.optional() }).nullish();
const event = z.object({
  event: z.literal("messages.upsert"),
  instance: instanceName,
  data: z.object({
    key: z.object({ fromMe: z.literal(false), remoteJid: jid, id: messageId }),
    messageTimestamp: z.number().int().positive().max(4_000_000_000),
    contextInfo: context,
    message: z.object({
      conversation: z.string().optional(),
      extendedTextMessage: z.object({ text: z.string(), contextInfo: context }).optional(),
    }),
  }),
});

export function evolutionCollectionInboundConfig() {
  const token = process.env.EVOLUTION_INBOUND_TOKEN;
  const instances = new Set((process.env.EVOLUTION_INBOUND_INSTANCES ?? "").split(",").map((name) => name.trim()).filter(Boolean));
  if (process.env.EVOLUTION_INBOUND_ENABLED !== "1" || !token || !/^[A-Za-z0-9_-]{32,128}$/.test(token) ||
      token === process.env.EVOLUTION_API_KEY || !instances.size || [...instances].some((name) => !instanceName.safeParse(name).success)) return null;
  return { token, instances };
}

export function parseEvolutionCollectionReply(value: unknown, instances: Set<string>) {
  const parsed = event.safeParse(value);
  if (!parsed.success || !instances.has(parsed.data.instance)) return null;
  const { instance, data } = parsed.data;
  const extended = data.message.extendedTextMessage;
  const outerQuote = data.contextInfo?.stanzaId;
  const innerQuote = extended?.contextInfo?.stanzaId;
  if (outerQuote && innerQuote && outerQuote !== innerQuote) return null;
  if (extended && data.message.conversation && data.message.conversation !== extended.text) return null;
  const quote = outerQuote ?? innerQuote;
  const message = (extended?.text ?? data.message.conversation)?.trim();
  if (!quote || quote === data.key.id || !message || message.length < 3 || message.length > 1970) return null;
  return {
    p_instance: instance, p_message_id: data.key.id, p_quoted_id: quote, p_jid: data.key.remoteJid,
    p_sent_at: new Date(data.messageTimestamp * 1000).toISOString(), p_message: message,
  };
}
