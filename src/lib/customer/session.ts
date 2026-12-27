import "server-only";
import { cache } from "react";
import { createHash, createHmac, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getPublicSupabaseConfig, serverFetch } from "@/lib/supabase/env";
import { logger } from "@/lib/logger";
import { CUSTOMER_DEMO_COOKIE, customerDemoEnabled, demoCustomerOverview } from "@/lib/customer/demo";
import type { CustomerNotice } from "@/lib/customer/notices";
import { CUSTOMER_OFFLINE_COOKIE, CUSTOMER_OFFLINE_COOKIE_OPTIONS } from "./offline-code";
import { REGISTRATION_COOKIE, REGISTRATION_COOKIE_OPTIONS, registrationSessionRpc, registrationToken } from "./registration";

/** Customer app session: random token in an httpOnly cookie; the database keeps only its SHA-256. */
export const CUSTOMER_COOKIE = "__Host-cmp_cliente";
export const LEGACY_CUSTOMER_COOKIE = "cmp_cliente";
export const CUSTOMER_COOKIE_OPTIONS = { httpOnly: true, secure: true, sameSite: "lax", path: "/" } as const;
export const CUSTOMER_SESSION_DAYS = 30;

/**
 * Ends a successful sign-in (code, WhatsApp link or biometrics): the session lives 30 days when the customer chose
 * "keep me signed in" on this device, 12 hours otherwise (the database sets it; without the migration it keeps 30
 * days). The cookie is persistent only when remembered.
 */
export async function finishCustomerLogin(admin: SupabaseClient, token: string, remember: boolean) {
  const { error } = await admin.rpc("customer_session_lifetime", { p_token_hash: sha256(token), p_remember: remember });
  if (error) logger.warn({ code: error.code }, "Failed to set customer session lifetime");
  const response = NextResponse.json({ ok: true });
  const cookieLifetime = remember ? { maxAge: CUSTOMER_SESSION_DAYS * 86400 } : {};
  response.cookies.set(CUSTOMER_COOKIE, token, { ...CUSTOMER_COOKIE_OPTIONS, ...cookieLifetime });
  const offlineUntil = Math.floor(Date.now() / 1000) + (cookieLifetime.maxAge ?? 12 * 3600);
  if (error) response.cookies.set(CUSTOMER_OFFLINE_COOKIE, "", { ...CUSTOMER_OFFLINE_COOKIE_OPTIONS, maxAge: 0 });
  else response.cookies.set(CUSTOMER_OFFLINE_COOKIE, `${offlineUntil}.${newSessionToken()}`, { ...CUSTOMER_OFFLINE_COOKIE_OPTIONS, ...cookieLifetime });
  response.cookies.set(LEGACY_CUSTOMER_COOKIE, "", { ...CUSTOMER_COOKIE_OPTIONS, maxAge: 0 });
  response.cookies.set(REGISTRATION_COOKIE, "", { ...REGISTRATION_COOKIE_OPTIONS, maxAge: 0 });
  return response;
}

export const newSessionToken = () => randomBytes(32).toString("base64url");
export const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");
/** Login code hash bound to the CPF with a server secret (the browser never sees or chooses it). */
export const loginCodeHash = (cpf: string, code: string) => {
  const secret = process.env.CRON_SECRET || process.env.SUPABASE_SECRET_KEY;
  if (!secret) throw new Error("CRON_SECRET or SUPABASE_SECRET_KEY is required to sign login codes.");
  return createHmac("sha256", secret).update(`cliente:${cpf}:${code}`).digest("hex");
};

export async function customerToken() {
  const jar = await cookies();
  const transitionRemaining = Date.parse(process.env.CUSTOMER_LEGACY_COOKIE_UNTIL ?? "") - Date.now();
  const legacyAllowed = transitionRemaining > 0 && transitionRemaining <= CUSTOMER_SESSION_DAYS * 86400_000;
  const value = jar.get(CUSTOMER_COOKIE)?.value ?? (legacyAllowed ? jar.get(LEGACY_CUSTOMER_COOKIE)?.value : "") ?? "";
  return /^[A-Za-z0-9_-]{43}$/.test(value) ? value : null;
}

/** Token-checked customer RPC with the public key (no admin key); ok: false on a database or network failure. */
async function customerRpcResult<T>(name: string, args: Record<string, unknown>): Promise<{ ok: true; data: T | null } | { ok: false }> {
  const config = getPublicSupabaseConfig();
  if (!config) return { ok: false };
  try {
    const response = await serverFetch(`${config.url}/rest/v1/rpc/${name}`, {
      method: "POST", cache: "no-store",
      headers: { apikey: config.publishableKey, Authorization: `Bearer ${config.publishableKey}`, "Content-Type": "application/json" },
      body: JSON.stringify(args),
    });
    // 4xx = the database refused the call (bad token, missing session): an answer, not an outage.
    if (!response.ok) return response.status < 500 ? { ok: true, data: null } : { ok: false };
    const text = await response.text();
    return { ok: true, data: text ? JSON.parse(text) as T : null };
  } catch {
    return { ok: false };
  }
}

/** Calls a token-checked customer RPC with the public key (no admin key); null on refusal or failure. */
export async function customerRpc<T>(name: string, args: Record<string, unknown>): Promise<T | null> {
  const result = await customerRpcResult<T>(name, args);
  return result.ok ? result.data : null;
}

export type CustomerAnnouncement = { id: string; title: string; body: string; tone: "info" | "aviso" | "promo"; visible_from: string };
export type CustomerActivityPreference = { event_key: string; event_at: string; read_at: string | null; archived_at: string | null };

/** Shared reads are deduplicated only within this server render, never across customer sessions. */
export const customerAnnouncements = cache((token: string) => customerRpc<CustomerAnnouncement[]>("customer_announcements_list", { p_token: token }));
export const customerNotices = cache((token: string) => customerRpc<CustomerNotice[]>("customer_notices_list", { p_token: token }));

export async function customerActivityFeed(token: string): Promise<{
  announcements: CustomerAnnouncement[] | null;
  notices: CustomerNotice[] | null;
  preferences: CustomerActivityPreference[] | null;
}> {
  const fallback = async () => {
    const [announcements, notices, preferences] = await Promise.all([
      customerAnnouncements(token),
      customerNotices(token),
      customerRpc<CustomerActivityPreference[]>("customer_activity_preferences", { p_token: token }),
    ]);
    return { announcements, notices, preferences };
  };
  const backendURL = process.env.GO_BACKEND_INTERNAL_URL?.trim();
  if (!backendURL) return fallback();
  try {
    const base = new URL(backendURL);
    if (!["http:", "https:"].includes(base.protocol) || base.username || base.password || base.search || base.hash) return fallback();
    const response = await serverFetch(new URL("/api/actions/customer/activity-feed", base), {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
      cache: "no-store",
      signal: AbortSignal.timeout(5_000),
    });
    if (response.status === 401) return { announcements: null, notices: null, preferences: null };
    if (!response.ok) return fallback();
    const data: unknown = await response.json();
    if (!data || typeof data !== "object") return fallback();
    const feed = data as Record<string, unknown>;
    const isListOrNull = (value: unknown) => value === null || Array.isArray(value);
    if (!isListOrNull(feed.announcements) || !isListOrNull(feed.notices) || !isListOrNull(feed.preferences)) return fallback();
    return {
      announcements: feed.announcements as CustomerAnnouncement[] | null,
      notices: feed.notices as CustomerNotice[] | null,
      preferences: feed.preferences as CustomerActivityPreference[] | null,
    };
  } catch {
    return fallback();
  }
}

export async function customerSessions(token: string): Promise<{
  id: string; user_agent: string | null; created_at: string; last_seen_at: string | null; current: boolean; expires_at?: string; remembered?: boolean;
}[] | null> {
  const fallback = () => customerRpc<{ id: string; user_agent: string | null; created_at: string; last_seen_at: string | null; current: boolean; expires_at?: string; remembered?: boolean }[]>(
    "customer_sessions_list", { p_token: token },
  );
  const backendURL = process.env.GO_BACKEND_INTERNAL_URL?.trim();
  if (!backendURL) return fallback();
  try {
    const base = new URL(backendURL);
    if (!["http:", "https:"].includes(base.protocol) || base.username || base.password || base.search || base.hash) return fallback();
    const response = await serverFetch(new URL("/api/actions/customer/session-list", base), {
      method: "POST", headers: { authorization: `Bearer ${token}` }, cache: "no-store", signal: AbortSignal.timeout(5_000),
    });
    if (response.status === 401) return null;
    if (!response.ok) return fallback();
    const data: unknown = await response.json();
    return data === null || Array.isArray(data) ? data as { id: string; user_agent: string | null; created_at: string; last_seen_at: string | null; current: boolean; expires_at?: string; remembered?: boolean }[] | null : fallback();
  } catch {
    return fallback();
  }
}

export type CustomerInstallment = { number: number; due_on: string; amount_cents: number; status: string; paid_at: string | null; paid_amount_cents: number | null; renegotiated: boolean; boleto_url: string | null; digitable_line: string | null; has_boleto_charge?: boolean; updated_cents: number | null };
export type CustomerPurchase = {
  sale_id: string; protocol: string; product: string; store: string; store_phone: string | null; created_at: string; status: string;
  late_fee_bps?: number | null; late_interest_monthly_bps?: number | null;
  sale_amount_cents: number; entry_cents: number; entry_status: string; entry_charge_method?: string | null; entry_pix: string | null; entry_pix_expires_at?: string | null; installment_count: number; frequency: string; total_installments_cents: number;
  contract_payment_allowed?: boolean;
  /** From 202611040087 (absent before that migration runs). */
  entry_paid_at?: string | null; addon_rate_bps?: number;
  payment_review_pending?: boolean; payment_update_pending?: boolean;
  contract: { status: string; accepted_at: string | null; sha256: string; body?: string } | null;
  installments: CustomerInstallment[];
  bundle_receipts?: { id: string; paid_at: string; paid_amount_cents: number; items: { number: number; amount_cents: number }[] }[];
  agreement: { original_cents?: number; late_charges_cents?: number; discount_cents?: number; total_cents: number; status: string; created_at?: string; installments: { number: number; is_entry: boolean; due_on: string; amount_cents: number; status: string; paid_at: string | null; paid_amount_cents?: number | null; boleto_url: string | null; digitable_line: string | null; updated_cents?: number | null }[] } | null;
};

export function purchaseReceiptDate(purchase: CustomerPurchase) {
  const accepted = purchase.contract?.accepted_at;
  if (!accepted || purchase.contract?.status !== "accepted" || !Number.isFinite(Date.parse(accepted))) return null;
  if (purchase.status !== "active" && purchase.status !== "paid") return null;
  const amounts = [purchase.sale_amount_cents, purchase.entry_cents, purchase.total_installments_cents, purchase.entry_cents + purchase.total_installments_cents];
  return amounts.every((cents) => Number.isSafeInteger(cents) && cents >= 0) && purchase.sale_amount_cents > 0 ? accepted : null;
}
export type CustomerRequest = { id: string; kind: string; message: string; status: string; response: string | null; created_at: string; responded_at: string | null; protocol: string | null; sale_id?: string | null };
export type CustomerOverview = {
  cpf: string; name: string; today: string; late_fee_bps?: number; late_interest_monthly_bps?: number; support: { phone: string | null; email: string | null; legal_name: string | null } | null;
  purchases: CustomerPurchase[]; requests: CustomerRequest[];
  registration?: { store: string; slug: string; active: boolean };
};

/**
 * Overview of the signed-in customer (once per request): null when there is no valid session, "unavailable" on a
 * database or network failure (the app then offers to try again instead of sending the customer to the login).
 */
export const loadCustomerOverviewResult = cache(async (): Promise<CustomerOverview | null | "unavailable"> => {
  const token = await customerToken();
  if (token) {
    const result = await customerRpcResult<CustomerOverview>("customer_overview", { p_token: token });
    if (!result.ok) return "unavailable";
    const overview = result.data;
    if (!overview) return null;
    // Older customer_overview definitions can return a misencoded default label.
    const purchases = overview.purchases.map((purchase) => purchase.product === "Compra no credi\u00c3\u00a1rio"
      ? { ...purchase, product: "Compra no crediário" }
      : purchase);
    return { ...overview, purchases };
  }
  const signup = await registrationToken();
  if (signup) {
    const result = await registrationSessionRpc("customer_registration_session", sha256(signup));
    if (!result || result.error) return "unavailable";
    const profile = result.data as { name: string; store: string; slug: string; today: string; active: boolean } | null;
    if (profile) return { name: profile.name, cpf: "", today: profile.today, support: null, purchases: [], requests: [],
      registration: { store: profile.store, slug: profile.slug, active: profile.active } };
  }
  return customerDemoEnabled() && (await cookies()).get(CUSTOMER_DEMO_COOKIE)?.value === "1" ? demoCustomerOverview() : null;
});

/** Overview of the signed-in customer, or null without a valid session or when the database is unavailable. */
export async function loadCustomerOverview() {
  const result = await loadCustomerOverviewResult();
  return result === "unavailable" ? null : result;
}

/** For app pages: the layout redirects without a session, but pages render in parallel, so they redirect too.
 * On a database failure it throws, and the app error screen offers to try again. */
export async function requireCustomerOverview() {
  const overview = await loadCustomerOverviewResult();
  if (overview === "unavailable") throw new Error("customer_overview_unavailable");
  if (!overview) redirect("/cliente");
  return overview;
}

export type OpenItem = { purchase: CustomerPurchase; key: string; label: string; due_on: string; amount_cents: number; late: boolean; boleto_url: string | null; digitable_line: string | null; has_boleto_charge?: boolean; pix?: string | null; /** Installment number (payable by Pix in the app); absent for entries and agreements. */ number?: number; /** Agreement installment number (payable by Pix in the app). */ agreementNumber?: number; /** Amount before late charges. */ original_cents?: number };

export function customerPaymentsAllowed(purchase: CustomerPurchase) {
  return purchase.contract_payment_allowed ?? purchase.contract?.status === "accepted";
}

/** Outstanding contractual balance, including amounts temporarily hidden until the contract is accepted. */
export function purchaseOutstandingCents(purchase: CustomerPurchase) {
  if (purchase.status === "cancelled") return 0;
  const entry = purchase.entry_cents > 0 && purchase.entry_status === "pending" && (purchase.entry_charge_method ?? "customer_pix") !== "store_pix"
    ? purchase.entry_cents : 0;
  const installments = purchase.installments
    .filter((item) => item.status !== "paid" && item.status !== "cancelled" && !item.renegotiated)
    .reduce((sum, item) => sum + Number(item.updated_cents ?? item.amount_cents), 0);
  const agreement = (purchase.agreement?.installments ?? []).filter((item) => item.status === "open")
    .reduce((sum, item) => sum + Number(item.updated_cents ?? item.amount_cents), 0);
  return entry + installments + agreement;
}

/** Everything the customer can pay now (pending entry, installments, agreement), by due date. */
export function openItems(overview: CustomerOverview): OpenItem[] {
  return overview.purchases.filter((purchase) => purchase.status !== "cancelled").flatMap((purchase): Omit<OpenItem, "key">[] => [
    ...(purchase.entry_cents > 0 && purchase.entry_status === "pending"
      && customerPaymentsAllowed(purchase)
      && (purchase.entry_charge_method ?? "customer_pix") !== "store_pix"
      ? [{ purchase, label: "Entrada", due_on: new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(purchase.created_at)), amount_cents: purchase.entry_cents, late: false, boleto_url: null, digitable_line: null, pix: purchase.entry_pix }] : []),
    ...(customerPaymentsAllowed(purchase)
      ? purchase.installments.filter((item) => item.status !== "paid" && item.status !== "cancelled" && !item.renegotiated)
        .map((item) => ({ purchase, number: purchase.status === "active" ? item.number : undefined, label: `Parcela ${item.number}/${purchase.installment_count}`, due_on: item.due_on, amount_cents: item.updated_cents ?? item.amount_cents, original_cents: item.amount_cents, late: item.due_on < overview.today, boleto_url: item.boleto_url, digitable_line: item.digitable_line, has_boleto_charge: item.has_boleto_charge }))
      : []),
    ...(customerPaymentsAllowed(purchase)
      ? (purchase.agreement?.installments ?? []).filter((item) => item.status === "open")
        .map((item) => ({ purchase, agreementNumber: purchase.agreement?.status === "active" ? item.number : undefined, label: item.is_entry ? "Entrada do acordo" : `Acordo ${item.number}`, due_on: item.due_on, amount_cents: item.updated_cents ?? item.amount_cents, original_cents: item.amount_cents, late: item.due_on < overview.today, boleto_url: item.boleto_url, digitable_line: item.digitable_line }))
      : []),
  ]).map((item) => ({ ...item, key: `${item.purchase.sale_id}-${item.label}` })).sort((a, b) => a.due_on.localeCompare(b.due_on));
}

/** Payments registered in the last `minutes` (entry, installments, agreement): shown as "Pagamento recebido". */
export function recentPayments(overview: CustomerOverview, minutes = 30) {
  const since = Date.now() - minutes * 60_000;
  return overview.purchases.flatMap((purchase) => [
    ...(purchase.entry_status === "paid" && purchase.entry_paid_at ? [{ saleId: purchase.sale_id, label: "Entrada", at: purchase.entry_paid_at }] : []),
    ...purchase.installments.filter((item) => item.status === "paid" && item.paid_at).map((item) => ({ saleId: purchase.sale_id, label: `Parcela ${item.number}/${purchase.installment_count}`, at: item.paid_at! })),
    ...(purchase.agreement?.installments ?? []).filter((item) => item.status === "paid" && item.paid_at).map((item) => ({ saleId: purchase.sale_id, label: item.is_entry ? "Entrada do acordo" : `Acordo ${item.number}`, at: item.paid_at! })),
  ]).filter((item) => Date.parse(item.at) >= since);
}

/** Purchases with an open "comprovante" request (the payment proof is being checked by CredCompras). */
export function proofPendingSales(overview: CustomerOverview) {
  const pending = overview.requests.filter((request) => request.kind === "comprovante" && request.status === "open")
    .map((request) => request.sale_id ?? overview.purchases.find((purchase) => purchase.protocol === request.protocol)?.sale_id)
    .filter((id): id is string => Boolean(id));
  for (const purchase of overview.purchases) {
    if (purchase.payment_review_pending === true) pending.push(purchase.sale_id);
  }
  return new Set(pending);
}

/** Purchases whose provider cancellations are being reconciled; stale payment codes must remain hidden. */
export function paymentUpdatePendingSales(overview: CustomerOverview) {
  return new Set(overview.purchases.filter((purchase) => purchase.payment_update_pending === true).map((purchase) => purchase.sale_id));
}

/** Newest CredCompras notice or request reply (ISO), for the "Novo" dot; null in demo mode or when there is none. */
export const latestNoticeAt = cache(async () => {
  const [token, overview] = await Promise.all([customerToken(), loadCustomerOverview()]);
  if (!token || !overview) return null;
  const [announcements, notices] = await Promise.all([
    customerAnnouncements(token),
    customerNotices(token),
  ]);
  const times = [...(announcements ?? []).map((item) => item.visible_from), ...(notices ?? []).map((item) => item.created_at), ...overview.requests.map((request) => request.responded_at)]
    .filter((value): value is string => Boolean(value)).map((value) => Date.parse(value)).filter(Number.isFinite);
  return times.length ? new Date(Math.max(...times)).toISOString() : null;
});
