import "server-only";
import { timingSafeEqual } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import { fetchProvider } from "@/lib/provider-observability";

export const BANK_PROVIDER = "asaas";
export type BankConfig = { baseUrl: string; apiKey: string; environment: "sandbox" | "production" };
/** Events the webhook handler acts on; the health check alerts when Asaas stops sending one of them. */
export const REQUIRED_WEBHOOK_EVENTS = ["PAYMENT_CONFIRMED", "PAYMENT_RECEIVED", "PAYMENT_REFUNDED", "PAYMENT_PARTIALLY_REFUNDED", "PAYMENT_REFUND_IN_PROGRESS", "PAYMENT_DELETED", "PAYMENT_RECEIVED_IN_CASH_UNDONE", "PAYMENT_CHARGEBACK_REQUESTED",
  "PAYMENT_CHARGEBACK_DISPUTE", "PAYMENT_AWAITING_CHARGEBACK_REVERSAL", "TRANSFER_DONE", "TRANSFER_FAILED", "TRANSFER_CANCELLED"] as const;
export function missingRequiredWebhookEvents(hooks: readonly { events?: unknown }[]) {
  // Keep compatibility with older API responses that omit the field, but treat an explicit [] as no subscriptions.
  if (!hooks.some((hook) => Array.isArray(hook.events))) return [];
  const configured = new Set(hooks.flatMap((hook) => Array.isArray(hook.events) ? hook.events : []));
  return REQUIRED_WEBHOOK_EVENTS.filter((event) => !configured.has(event));
}
// Subscribed only when the Asaas account has Pix Automático enabled (the API refuses them otherwise, 2026-11-13).
export const PIX_AUTOMATIC_WEBHOOK_EVENTS = ["PIX_AUTOMATIC_RECURRING_AUTHORIZATION_CREATED", "PIX_AUTOMATIC_RECURRING_AUTHORIZATION_ACTIVATED", "PIX_AUTOMATIC_RECURRING_AUTHORIZATION_REFUSED", "PIX_AUTOMATIC_RECURRING_AUTHORIZATION_CANCELLED", "PIX_AUTOMATIC_RECURRING_AUTHORIZATION_EXPIRED",
  "PIX_AUTOMATIC_RECURRING_PAYMENT_INSTRUCTION_REFUSED", "PAYMENT_OVERDUE"] as const;
export class BankError extends Error {
  constructor(readonly code: string, readonly status: number, readonly ambiguous: boolean) { super(code); }
}
export function getBankConfig(): BankConfig | null {
  const environment = process.env.ASAAS_ENV;
  const apiKey = process.env.ASAAS_API_KEY?.trim();
  const token = process.env.ASAAS_WEBHOOK_TOKEN;
  if (!token || token.length < 32 || token.length > 255 || /\s/.test(token) || token === apiKey) return null;
  if (process.env.ASAAS_ENABLED !== "true" || !apiKey || !["sandbox", "production"].includes(environment ?? "")) return null;
  return { apiKey, environment: environment as BankConfig["environment"], baseUrl: environment === "production" ? "https://api.asaas.com/v3" : "https://api-sandbox.asaas.com/v3" };
}
export function centsToAmount(cents: number) {
  if (!Number.isSafeInteger(cents) || cents <= 0) throw new BankError("invalid_amount", 0, false);
  return `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, "0")}`;
}
export function amountToCents(value: unknown, unit: "reais" | "cents") {
  const text = String(value ?? "").trim();
  const match = unit === "cents" ? /^(\d+)$/.exec(text) : /^(\d+)(?:\.(\d{1,2}))?$/.exec(text);
  if (!match) return Number.NaN;
  const amount = unit === "cents" ? Number(match[1]) : Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  return Number.isSafeInteger(amount) ? amount : Number.NaN;
}
export function verifyAsaasWebhook(headers: Headers, secret: string | undefined, apiKey: string | undefined) {
  const received = headers.get("asaas-access-token");
  if (!secret || secret.length < 32 || secret.length > 255 || /\s/.test(secret) || secret === apiKey || !received) return false;
  const a = Buffer.from(received), b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}
export async function asaasRequest(config: BankConfig, path: string, method: "GET" | "POST" | "DELETE" = "GET", body?: unknown): Promise<Record<string, unknown>> {
  if (!path.startsWith("/") || path.startsWith("//")) throw new BankError("invalid_path", 0, false);
  const read = method === "GET";
  const deadline = performance.now() + 12_000;
  let response: Response | undefined;
  for (let attempt = 0; attempt < (read ? 2 : 1); attempt++) {
    const availableMs = Math.max(1, Math.ceil(deadline - performance.now()));
    try {
      response = await fetchProvider("asaas", config.baseUrl + path, { method, redirect: "error", cache: "no-store",
        signal: AbortSignal.timeout(read && attempt === 0 ? Math.min(7_000, availableMs) : availableMs),
        headers: { access_token: config.apiKey, "User-Agent": "CredMaisPayBoletos/1.0", "Content-Type": "application/json", Accept: "application/json" },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    } catch { response = undefined; }
    // Mutations use the existing reconciliation workflow after an inconclusive response.
    if (!read || attempt > 0 || (response && ![429, 500, 502, 503, 504].includes(response.status))) break;
    const reset = response?.status === 429 ? response.headers.get("ratelimit-reset") : null;
    const delay = reset && /^\d+$/.test(reset) ? Math.max(500, Number(reset) * 1_000) : response?.status === 429 ? 500 : 250;
    if (delay > 2_000 || performance.now() + delay + 500 >= deadline) break;
    void response?.body?.cancel().catch(() => undefined);
    await wait(delay + Math.floor(Math.random() * 100));
  }
  if (!response) throw new BankError("asaas_network_error", 0, true);
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    // Asaas explains a rejection in errors[].description; logged without ids or request data. A JSON line like the
    // app logger, written directly because this module is also loaded standalone by the tests.
    const errors = !path.startsWith("/pix/addressKeys/external?") && Array.isArray(payload?.errors)
      ? payload.errors.map((item: { description?: unknown }) => String(item?.description ?? "").slice(0, 200)) : [];
    console.warn(JSON.stringify({ level: 40, time: Date.now(), status: response.status, method, path: path.split("?")[0].replace(/(pay|cus|tra)_[A-Za-z0-9_-]+/g, "$1_*"), errors, msg: "Asaas request rejected" }));
    throw new BankError(`asaas_http_${response.status}`, response.status, ![400, 401, 403, 404, 405, 422].includes(response.status));
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw new BankError("asaas_invalid_response", response.status, true);
  return payload;
}
/** Pix Automático authorization as Asaas reports it (status read from the API, never from the webhook body). */
export async function getPixAutomaticAuthorization(config: BankConfig, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new BankError("invalid_authorization_id", 0, false);
  const data = await asaasRequest(config, `/pix/automatic/authorizations/${id}`);
  if (typeof data.id !== "string" || typeof data.status !== "string") throw new BankError("asaas_invalid_authorization", 0, true);
  return data as { id: string; status: string; customerId?: string; contractId?: string; frequency?: string; value?: number | null; cancellationReason?: string | null };
}
export type AsaasPayment = { id: string; customer: string; billingType: string; value: number | string; netValue?: number | string; originalValue?: number | string | null; deleted?: boolean; status: string; externalReference: string; dueDate?: string; bankSlipUrl?: string; invoiceUrl?: string; paymentDate?: string; clientPaymentDate?: string; confirmedDate?: string };
export function confirmedRefundCents(event: string, payment: AsaasPayment & { refunds?: unknown }) {
  const full = event === "PAYMENT_REFUNDED";
  if (full ? payment.status !== "REFUNDED" : event !== "PAYMENT_PARTIALLY_REFUNDED" || !["CONFIRMED", "RECEIVED", "PARTIALLY_REFUNDED"].includes(payment.status)) return null;
  if (!Array.isArray(payment.refunds)) return null;
  let total = 0;
  for (const refund of payment.refunds) {
    if (!refund || typeof refund !== "object" || typeof refund.status !== "string") return null;
    if (refund.status !== "DONE") continue;
    const cents = amountToCents(refund.value, "reais");
    if (!Number.isSafeInteger(cents) || cents <= 0) return null;
    total += cents;
  }
  const gross = amountToCents(payment.value, "reais");
  return Number.isSafeInteger(total) && total > 0 && (full ? total === gross : total < gross) ? total : null;
}
export function paymentData(payload: Record<string, unknown>): AsaasPayment {
  // A payment Asaas generates by itself (Pix received on the account key, first Pix Automático payment) has no
  // external reference: it is valid, it just matches no app operation.
  if (payload.externalReference === null || payload.externalReference === undefined) payload = { ...payload, externalReference: "" };
  if (typeof payload.id !== "string" || !/^pay_[A-Za-z0-9_-]{1,100}$/.test(payload.id) || typeof payload.customer !== "string" || !/^cus_[A-Za-z0-9_-]+$/.test(payload.customer)
    || typeof payload.status !== "string" || typeof payload.billingType !== "string" || typeof payload.externalReference !== "string" || !Number.isSafeInteger(amountToCents(payload.value, "reais")) || amountToCents(payload.value, "reais") <= 0) throw new BankError("asaas_invalid_payment", 0, true);
  return payload as unknown as AsaasPayment;
}
export async function getPayment(config: BankConfig, id: string) {
  if (!/^pay_[A-Za-z0-9_-]{1,100}$/.test(id)) throw new BankError("invalid_charge_id", 0, false);
  const data = paymentData(await asaasRequest(config, `/payments/${encodeURIComponent(id)}`));
  if (data.id !== id) throw new BankError("asaas_payment_mismatch", 0, true);
  return data;
}
export async function getTransfer(config: BankConfig, id: string) {
  if (!/^[A-Za-z0-9_-]{1,120}$/.test(id)) throw new BankError("invalid_transfer_id", 0, false);
  const data = await asaasRequest(config, `/transfers/${encodeURIComponent(id)}`);
  if (data.id !== id || typeof data.status !== "string" || !Number.isSafeInteger(amountToCents(data.value, "reais"))) throw new BankError("asaas_invalid_transfer", 0, true);
  return data;
}