import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * CredMaisPay Bank account API (https://bank.credmaispay.com/docs). Server only.
 *
 * The docs disagree on which key prefix is sandbox (`sk_sbx_` vs `sk_test_`, and one page says
 * `sk_test_` moves real money). To avoid paying out real money by mistake, the environment must be
 * declared explicitly and only `sk_sbx_` (sandbox) or `sk_live_` (production) keys are accepted.
 */
export const BANK_PROVIDER = "credmaispay_bank";
const DEFAULT_BASE_URL = "https://bank.credmaispay.com/api";

export type BankConfig = { baseUrl: string; apiKey: string; environment: "sandbox" | "production" };

export function getBankConfig(): BankConfig | null {
  const apiKey = process.env.CREDMAISPAY_BANK_API_KEY;
  const environment = process.env.CREDMAISPAY_BANK_ENV;
  if (!apiKey || (environment !== "sandbox" && environment !== "production")) return null;
  if (environment === "sandbox" && !apiKey.startsWith("sk_sbx_")) return null;
  if (environment === "production" && !apiKey.startsWith("sk_live_")) return null;
  const baseUrl = (process.env.CREDMAISPAY_BANK_BASE_URL || DEFAULT_BASE_URL).replace(/\/$/, "");
  if (!baseUrl.startsWith("https://")) return null;
  return { baseUrl, apiKey, environment };
}

export class BankError extends Error {
  /**
   * `ambiguous` means the bank may have executed the request (timeout, 5xx, reconciliation).
   * Such requests are only ever repeated with the same idempotency key.
   */
  constructor(readonly code: string, readonly status: number, readonly ambiguous: boolean) {
    super(code);
  }
}

/** Integer cents to the decimal string the API expects ("49.90"). */
export function centsToAmount(cents: number) {
  if (!Number.isSafeInteger(cents) || cents <= 0) throw new BankError("invalid_amount", 0, false);
  return `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, "0")}`;
}

/** Amount from the API ("49.90", "4990" in webhooks) to integer cents. */
export function amountToCents(value: unknown, unit: "reais" | "cents") {
  const text = String(value ?? "").trim();
  if (unit === "cents") return /^\d+$/.test(text) ? Number(text) : Number.NaN;
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(text);
  return match ? Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0")) : Number.NaN;
}

async function request<T>(config: BankConfig, path: string, options: { method?: "GET" | "POST"; body?: unknown; idempotencyKey?: string } = {}): Promise<T> {
  const headers: Record<string, string> = { Authorization: `Bearer ${config.apiKey}`, Accept: "application/json" };
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  if (options.idempotencyKey) {
    if (!/^[A-Za-z0-9_.:-]{8,128}$/.test(options.idempotencyKey)) throw new BankError("invalid_idempotency_key", 0, false);
    headers["Idempotency-Key"] = options.idempotencyKey;
  }
  let response: Response;
  try {
    response = await fetch(`${config.baseUrl}${path}`, {
      method: options.method ?? "GET",
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: AbortSignal.timeout(20_000),
      cache: "no-store",
    });
  } catch {
    throw new BankError("network_error", 0, true);
  }
  const payload = await response.json().catch(() => null) as Record<string, unknown> | null;
  if (!response.ok) {
    const code = typeof payload?.error === "string" ? payload.error.slice(0, 80) : `http_${response.status}`;
    throw new BankError(code, response.status, response.status >= 500 || code === "pending_reconciliation");
  }
  return (payload ?? {}) as T;
}

export type PixCharge = { id: string; status: "open" | "paid" | "expired" | "cancelled" | "refunded"; amount: string; copyPaste: string; expiresAt: string; externalReference?: string };

export function createPixCharge(config: BankConfig, input: {
  amountCents: number;
  description: string;
  externalReference: string;
  expiresInSeconds: number;
  payer?: { name: string; email?: string; document?: string };
  idempotencyKey: string;
}) {
  return request<PixCharge>(config, "/v1/pix/charges", {
    method: "POST",
    idempotencyKey: input.idempotencyKey,
    body: {
      amount: centsToAmount(input.amountCents),
      description: input.description.slice(0, 140),
      expiresIn: input.expiresInSeconds,
      externalReference: input.externalReference.slice(0, 120),
      ...(input.payer ? { payer: input.payer } : {}),
    },
  });
}

export function getPixCharge(config: BankConfig, chargeId: string) {
  return request<PixCharge>(config, `/v1/pix/charges/${encodeURIComponent(chargeId)}`);
}

export type BankTransfer = { id: string; status?: string };

/** Internal transfer to another account on the bank (store account nickname or UUID). */
export function createTransfer(config: BankConfig, input: { amountCents: number; to: string; description: string; idempotencyKey: string }) {
  return request<BankTransfer>(config, "/v1/transfers", {
    method: "POST",
    idempotencyKey: input.idempotencyKey,
    body: { amount: centsToAmount(input.amountCents), to: input.to, description: input.description.slice(0, 140) },
  });
}

export function createPixPayout(config: BankConfig, input: { amountCents: number; pixKey: string; pixKeyType: string; description: string; idempotencyKey: string }) {
  return request<BankTransfer>(config, "/v1/pix/payouts", {
    method: "POST",
    idempotencyKey: input.idempotencyKey,
    body: { amount: centsToAmount(input.amountCents), pixKey: input.pixKey, pixKeyType: input.pixKeyType, description: input.description.slice(0, 140) },
  });
}

/**
 * Verifies `x-webhook-signature` = hex HMAC-SHA256 of "<x-webhook-timestamp>.<raw body>" and rejects
 * events older or newer than 300 seconds. Always pass the raw request body, never re-serialized JSON.
 */
export function verifyBankWebhook(rawBody: string, headers: Headers, secret: string, now = Date.now()) {
  const signature = headers.get("x-webhook-signature")?.trim().replace(/^sha256=/i, "") ?? "";
  const timestamp = headers.get("x-webhook-timestamp")?.trim() ?? "";
  if (!signature || !timestamp || !/^[0-9a-f]+$/i.test(signature)) return false;
  const numeric = Number(timestamp);
  const sentAt = Number.isFinite(numeric) && /^\d+$/.test(timestamp) ? (numeric > 1e12 ? numeric : numeric * 1000) : Date.parse(timestamp);
  if (!Number.isFinite(sentAt) || Math.abs(now - sentAt) > 300_000) return false;
  const expected = createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest();
  const received = Buffer.from(signature, "hex");
  return received.length === expected.length && timingSafeEqual(received, expected);
}
