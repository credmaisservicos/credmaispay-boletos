import "server-only";

/**
 * Evolution API (WhatsApp) for the crediário owner. Server only: the instance belongs to CredMaisPay
 * and is used for customer billing reminders and operator alerts. Stores never use it.
 */
export type EvolutionConfig = { baseUrl: string; apiKey: string; instance: string };

export function getEvolutionConfig(): EvolutionConfig | null {
  const baseUrl = process.env.EVOLUTION_API_URL?.replace(/\/+$/, "");
  const apiKey = process.env.EVOLUTION_API_KEY;
  const instance = process.env.EVOLUTION_INSTANCE;
  return baseUrl && apiKey && instance ? { baseUrl, apiKey, instance } : null;
}

/** Brazilian phone to the international digits Evolution expects (55 + DDD + number). */
export function toWhatsAppNumber(input: string) {
  const digits = input.replace(/\D/g, "");
  if (digits.length === 10 || digits.length === 11) return `55${digits}`;
  if ((digits.length === 12 || digits.length === 13) && digits.startsWith("55")) return digits;
  return null;
}

async function call<T>(config: EvolutionConfig, path: string, init?: { method?: "GET" | "POST"; body?: unknown }) {
  const response = await fetch(`${config.baseUrl}${path}`, {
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

/** QR code (data URL) to connect the instance; null when already connected. */
export async function getConnectQr(config: EvolutionConfig) {
  const payload = await call<{ base64?: string; pairingCode?: string }>(config, `/instance/connect/${encodeURIComponent(config.instance)}`);
  return payload.base64?.startsWith("data:image/") ? payload.base64 : null;
}

export async function sendText(config: EvolutionConfig, number: string, text: string) {
  const payload = await call<{ key?: { id?: string }; messageId?: string }>(config, `/message/sendText/${encodeURIComponent(config.instance)}`, {
    method: "POST",
    body: { number, text },
  });
  return payload.key?.id ?? payload.messageId ?? null;
}
