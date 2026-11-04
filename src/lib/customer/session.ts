import "server-only";
import { cache } from "react";
import { createHash, createHmac, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getPublicSupabaseConfig, serverFetch } from "@/lib/supabase/env";
import { CUSTOMER_DEMO_COOKIE, customerDemoEnabled, demoCustomerOverview } from "@/lib/customer/demo";

/** Customer app session: random token in an httpOnly cookie; the database keeps only its SHA-256. */
export const CUSTOMER_COOKIE = "cmp_cliente";
export const CUSTOMER_SESSION_DAYS = 30;

export const newSessionToken = () => randomBytes(32).toString("base64url");
export const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");
/** Login code hash bound to the CPF with a server secret (the browser never sees or chooses it). */
export const loginCodeHash = (cpf: string, code: string) => {
  const secret = process.env.CRON_SECRET || process.env.SUPABASE_SECRET_KEY;
  if (!secret) throw new Error("CRON_SECRET or SUPABASE_SECRET_KEY is required to sign login codes.");
  return createHmac("sha256", secret).update(`cliente:${cpf}:${code}`).digest("hex");
};

export async function customerToken() {
  const value = (await cookies()).get(CUSTOMER_COOKIE)?.value ?? "";
  return /^[A-Za-z0-9_-]{43}$/.test(value) ? value : null;
}

/** Calls a token-checked customer RPC with the public key (no admin key). */
export async function customerRpc<T>(name: string, args: Record<string, unknown>): Promise<T | null> {
  const config = getPublicSupabaseConfig();
  if (!config) return null;
  const response = await serverFetch(`${config.url}/rest/v1/rpc/${name}`, {
    method: "POST", cache: "no-store",
    headers: { apikey: config.publishableKey, Authorization: `Bearer ${config.publishableKey}`, "Content-Type": "application/json" },
    body: JSON.stringify(args),
  });
  if (!response.ok) return null;
  const text = await response.text();
  return text ? JSON.parse(text) as T : null;
}

export type CustomerInstallment = { number: number; due_on: string; amount_cents: number; status: string; paid_at: string | null; paid_amount_cents: number | null; renegotiated: boolean; boleto_url: string | null; digitable_line: string | null; updated_cents: number | null };
export type CustomerPurchase = {
  sale_id: string; protocol: string; product: string; store: string; store_phone: string | null; created_at: string; status: string;
  sale_amount_cents: number; entry_cents: number; entry_status: string; entry_pix: string | null; installment_count: number; frequency: string; total_installments_cents: number;
  contract: { status: string; accepted_at: string | null; sha256: string; body: string } | null;
  installments: CustomerInstallment[];
  agreement: { total_cents: number; status: string; installments: { number: number; is_entry: boolean; due_on: string; amount_cents: number; status: string; paid_at: string | null; boleto_url: string | null; digitable_line: string | null }[] } | null;
};
export type CustomerRequest = { id: string; kind: string; message: string; status: string; response: string | null; created_at: string; responded_at: string | null; protocol: string | null };
export type CustomerOverview = {
  cpf: string; name: string; today: string; support: { phone: string | null; email: string | null; legal_name: string | null } | null;
  purchases: CustomerPurchase[]; requests: CustomerRequest[];
};

/** Overview of the signed-in customer (once per request), or null when there is no valid session. */
export const loadCustomerOverview = cache(async () => {
  const token = await customerToken();
  if (!token) return customerDemoEnabled() && (await cookies()).get(CUSTOMER_DEMO_COOKIE)?.value === "1" ? demoCustomerOverview() : null;
  return customerRpc<CustomerOverview>("customer_overview", { p_token: token });
});

/** For app pages: the layout redirects without a session, but pages render in parallel, so they redirect too. */
export async function requireCustomerOverview() {
  const overview = await loadCustomerOverview();
  if (!overview) redirect("/cliente");
  return overview;
}

export type OpenItem = { purchase: CustomerPurchase; key: string; label: string; due_on: string; amount_cents: number; late: boolean; boleto_url: string | null; digitable_line: string | null; pix?: string | null; /** Installment number (payable by Pix in the app); absent for entries and agreements. */ number?: number };

/** Everything the customer can pay now (pending entry, installments, agreement), by due date. */
export function openItems(overview: CustomerOverview): OpenItem[] {
  return overview.purchases.filter((purchase) => purchase.status !== "cancelled").flatMap((purchase): Omit<OpenItem, "key">[] => [
    ...(purchase.entry_cents > 0 && !["paid", "not_required"].includes(purchase.entry_status)
      ? [{ purchase, label: "Entrada", due_on: new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(purchase.created_at)), amount_cents: purchase.entry_cents, late: false, boleto_url: null, digitable_line: null, pix: purchase.entry_pix }] : []),
    ...purchase.installments.filter((item) => item.status !== "paid" && item.status !== "cancelled" && !item.renegotiated)
      .map((item) => ({ purchase, number: purchase.status === "active" ? item.number : undefined, label: `Parcela ${item.number}/${purchase.installment_count}`, due_on: item.due_on, amount_cents: item.updated_cents ?? item.amount_cents, late: item.due_on < overview.today, boleto_url: item.boleto_url, digitable_line: item.digitable_line })),
    ...(purchase.agreement?.installments ?? []).filter((item) => item.status === "open")
      .map((item) => ({ purchase, label: item.is_entry ? "Entrada do acordo" : `Acordo ${item.number}`, due_on: item.due_on, amount_cents: item.amount_cents, late: item.due_on < overview.today, boleto_url: item.boleto_url, digitable_line: item.digitable_line })),
  ]).map((item) => ({ ...item, key: `${item.purchase.sale_id}-${item.label}` })).sort((a, b) => a.due_on.localeCompare(b.due_on));
}
