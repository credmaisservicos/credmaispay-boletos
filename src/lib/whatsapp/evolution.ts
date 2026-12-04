import "server-only";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { fetchProvider } from "@/lib/provider-observability";

/** Evolution API credentials stay on the server. Stores never use this WhatsApp connection. */
export type EvolutionConfig = { baseUrl: string; apiKey: string; instance: string };
type EvolutionApiConfig = Pick<EvolutionConfig, "baseUrl" | "apiKey">;
export type EvolutionSendStatus = "accepted" | "failed" | "unknown";
type EvolutionSentText = { key?: { id?: string; fromMe?: boolean; remoteJid?: string }; messageId?: string };
type EvolutionSendReceipt = { status: EvolutionSendStatus; receipt?: { instance: string; id: string; jid: string } };

export function getEvolutionApiConfig(): EvolutionApiConfig | null {
  const baseUrl = process.env.EVOLUTION_API_URL?.replace(/\/+$/, "");
  const apiKey = process.env.EVOLUTION_API_KEY;
  return baseUrl && apiKey ? { baseUrl, apiKey } : null;
}

export function getEvolutionConfig(instance = process.env.EVOLUTION_INSTANCE): EvolutionConfig | null {
  const api = getEvolutionApiConfig();
  return api && instance ? { ...api, instance } : null;
}

let senderCache: { expiresAt: number; configs: EvolutionConfig[] } | null = null;

export function invalidateEvolutionSenderCache() { senderCache = null; }

export async function getEvolutionConfigs(): Promise<EvolutionConfig[]> {
  const api = getEvolutionApiConfig();
  if (!api) return [];
  if (senderCache && senderCache.expiresAt > Date.now()) return senderCache.configs;
  let names: string[] = [];
  try {
    const admin = createSupabaseAdminClient();
    if (!admin) throw new Error("sender_config_unavailable");
    const { data, error } = await admin.rpc("get_whatsapp_sender_config");
    if (error || !data || typeof data !== "object" || Array.isArray(data)) throw new Error("sender_config_unavailable");
    const config = data as { managed?: unknown; instance_names?: unknown };
    names = Array.isArray(config.instance_names) ? config.instance_names.filter((name): name is string => typeof name === "string") : [];
    if (!names.length && config.managed === false && process.env.EVOLUTION_INSTANCE) names = [process.env.EVOLUTION_INSTANCE];
  } catch { names = []; }
  const configs = [...new Set(names)].map((instance) => ({ ...api, instance }));
  senderCache = { expiresAt: Date.now() + 30_000, configs };
  return configs;
}

export async function getAnyConnectionState() {
  const configs = await getEvolutionConfigs();
  if (!configs.length) return "not_configured";
  let unreachable = false;
  for (const config of configs) {
    try { if (await getConnectionState(config) === "open") return "open"; }
    catch { unreachable = true; }
  }
  return unreachable ? "unreachable" : "close";
}

/** Brazilian phone to the international digits Evolution expects (55 + DDD + number). */
export function toWhatsAppNumber(input: string) {
  const digits = input.replace(/\D/g, "");
  if (digits.length === 10 || digits.length === 11) return `55${digits}`;
  if ((digits.length === 12 || digits.length === 13) && digits.startsWith("55")) return digits;
  return null;
}

async function call<T>(config: EvolutionApiConfig, path: string, init?: { method?: "GET" | "POST" | "DELETE"; body?: unknown }) {
  const response = await fetchProvider("evolution", `${config.baseUrl}${path}`, {
    method: init?.method ?? "GET",
    headers: { apikey: config.apiKey, ...(init?.body ? { "Content-Type": "application/json" } : {}) },
    body: init?.body ? JSON.stringify(init.body) : undefined,
    signal: AbortSignal.timeout(15_000),
    cache: "no-store",
  });
  const payload = await response.json().catch(() => ({})) as T;
  if (!response.ok) throw new Error(`evolution_http_${response.status}`);
  return payload;
}

export async function getConnectionState(config: EvolutionConfig) {
  const payload = await call<{ instance?: { state?: string } }>(config, `/instance/connectionState/${encodeURIComponent(config.instance)}`);
  return payload.instance?.state ?? "unknown";
}

/** Returns only the connected phone; Evolution's instance response may also contain credentials. */
export async function getEvolutionInstanceNumber(config: EvolutionConfig) {
  const payload = await call<Array<{ instance?: { instanceName?: string; owner?: string; ownerJid?: string; number?: string } }>>(
    config,
    `/instance/fetchInstances?instanceName=${encodeURIComponent(config.instance)}`,
  );
  const instance = Array.isArray(payload) ? payload.find((row) => row.instance?.instanceName === config.instance)?.instance : undefined;
  const jid = instance?.owner ?? instance?.ownerJid ?? instance?.number;
  if (typeof jid !== "string") return null;
  const number = jid.split("@")[0].split(":")[0].replace(/\D/g, "");
  return number || null;
}

/** QR code (data URL) to connect the instance; null when already connected. */
export async function getConnectQr(config: EvolutionConfig) {
  const payload = await call<{ base64?: string; qrcode?: { base64?: string } }>(config, `/instance/connect/${encodeURIComponent(config.instance)}`);
  const qr = payload.base64 ?? payload.qrcode?.base64;
  return qr?.startsWith("data:image/") ? qr : null;
}

export async function createEvolutionInstance(instance: string) {
  const api = getEvolutionApiConfig();
  if (!api) throw new Error("evolution_not_configured");
  await call(api, "/instance/create", { method: "POST", body: { instanceName: instance, integration: "WHATSAPP-BAILEYS", qrcode: true } });
}

export async function logoutEvolutionInstance(config: EvolutionConfig) {
  await call(config, `/instance/logout/${encodeURIComponent(config.instance)}`, { method: "DELETE" });
}

export async function deleteEvolutionInstance(instance: string) {
  const api = getEvolutionApiConfig();
  if (!api) throw new Error("evolution_not_configured");
  try { await call(api, `/instance/delete/${encodeURIComponent(instance)}`, { method: "DELETE" }); }
  catch (error) {
    if (!(error instanceof Error) || error.message !== "evolution_http_404") throw error;
  }
}

function sendTextMessage(config: EvolutionConfig, number: string, text: string) {
  return call<EvolutionSentText>(config, `/message/sendText/${encodeURIComponent(config.instance)}`, {
    method: "POST",
    body: { number, text },
  });
}

export async function sendText(config: EvolutionConfig, number: string, text: string) {
  const payload = await sendTextMessage(config, number, text);
  return payload.key?.id ?? payload.messageId ?? null;
}

/** Fail over only before a send or after an explicit provider rejection; an ambiguous send is never duplicated. */
export async function sendTextWithFallbackReceipt(number: string, text: string, configs?: EvolutionConfig[]): Promise<EvolutionSendReceipt> {
  const senders = configs ?? await getEvolutionConfigs();
  for (const config of senders) {
    try {
      if (await getConnectionState(config) !== "open") continue;
    } catch { continue; }
    try {
      const { key } = await sendTextMessage(config, number, text);
      const receipt = key?.fromMe === true && typeof key.id === "string" && /^[A-Za-z0-9._:-]{1,160}$/.test(key.id) && key.remoteJid === `${number}@s.whatsapp.net`
        ? { instance: config.instance, id: key.id, jid: key.remoteJid } : undefined;
      return { status: "accepted", receipt };
    } catch (error) {
      const status = error instanceof Error ? Number(error.message.match(/^evolution_http_(\d+)$/)?.[1]) : 0;
      if ([400, 401, 403, 404, 405, 413, 415, 422, 429].includes(status)) continue;
      return { status: "unknown" };
    }
  }
  return { status: "failed" };
}

export async function sendTextWithFallback(number: string, text: string, configs?: EvolutionConfig[]): Promise<EvolutionSendStatus> {
  return (await sendTextWithFallbackReceipt(number, text, configs)).status;
}
