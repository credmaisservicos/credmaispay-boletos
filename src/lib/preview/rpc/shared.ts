// Part of the preview RPC emulation (see ../rpc.ts).
import "server-only";
import { PREVIEW_FIELD_ID, PREVIEW_TABLES } from "@/lib/preview/fixtures";

export type Row = Record<string, unknown>;

export const table = (name: string) => PREVIEW_TABLES[name] ?? [];

export const today = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

export const addDays = (day: string, offset: number) =>
  new Date(Date.parse(`${day}T12:00:00Z`) + offset * 86_400_000).toISOString().slice(0, 10);

export const cents = (rows: Row[]) => rows.reduce((sum, row) => sum + Number(row.amount_cents ?? 0), 0);

export const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

export const brazilDay = (iso: unknown) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(String(iso)));

export const brazilHour = (iso: unknown) =>
  Number(
    new Intl.DateTimeFormat("en-US", { timeZone: "America/Sao_Paulo", hour: "numeric", hourCycle: "h23" }).format(new Date(String(iso))),
  );

export const daysAgoIso = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();

export const monthEnd = (offset: number) => {
  const [year, month] = today().split("-").map(Number);
  return new Date(Date.UTC(year, month + offset, 0)).toISOString().slice(0, 10);
};

export const memberEmails = (storeId: unknown) =>
  table("user_memberships")
    .filter((row) => row.store_id === storeId)
    .map((row, index): Row => ({ ...row, email: index === 0 ? "responsavel@exemplo.com.br" : `equipe${index}@exemplo.com.br` }));

/** The last `count` months ("YYYY-MM"), oldest first, ending in the current month. */
export const monthKeys = (count: number) => {
  const [year, month] = today().split("-").map(Number);
  return Array.from({ length: count }, (_, i) => new Date(Date.UTC(year, month - count + i, 1)).toISOString().slice(0, 7));
};

/** Gentle growth with a wave, ~0.6 to 1.2 (fictitious); `i` of `count` points, the last one is the current month. */
export const curve = (i: number, count: number) => 0.62 + 0.5 * (i / Math.max(count - 1, 1)) + 0.07 * Math.sin(i * 1.7);

export const cents100 = (value: number) => Math.round(value / 100) * 100;

export const isOpen = (row: Row) => row.status !== "paid" && row.status !== "cancelled";

export const daysBetween = (later: string, earlier: string) =>
  Math.round((Date.parse(`${later}T12:00:00Z`) - Date.parse(`${earlier}T12:00:00Z`)) / 86_400_000);

export const lateDays = (row: Row) => daysBetween(today(), String(row.due_on));

/** Store share of an installment: its principal part, net of the 5% CredCompras commission (fictitious rule). */
export const storeShare = (installment: Row) => {
  const sale = table("sales").find((row) => row.id === installment.sale_id);
  if (!sale) return 0;
  const principal = Number(sale.sale_amount_cents) - Number(sale.entry_cents);
  return Math.round(((Number(installment.amount_cents) * principal) / Number(sale.total_installments_cents)) * 0.95);
};

export const OPERATOR_NAME = "Operador CredCompras";

export const realStores = () => table("stores").filter((row) => row.active && !String(row.slug).startsWith("loja-teste-qa-"));

export const storeNameOf = (id: unknown) => String(table("stores").find((row) => row.id === id)?.name ?? "Loja");

export const applicationOf = (id: unknown) => table("applications").find((row) => row.id === id);

export const customerOf = (id: unknown) => table("customers").find((row) => row.id === id);

export const monthOf = (iso: unknown) => brazilDay(iso).slice(0, 7);

export const lower = (value: unknown) =>
  String(value ?? "")
    .trim()
    .toLocaleLowerCase("pt-BR");

export const digitsOf = (value: unknown) => String(value ?? "").replace(/\D/g, "");

/** Open installments of active sales that are not inside an agreement (what is still to be collected). */
export const openInstallments = () =>
  table("installments").filter(
    (row) => isOpen(row) && !row.agreement_id && table("sales").some((sale) => sale.id === row.sale_id && sale.status === "active"),
  );

export const pageOf = (rows: Row[], page: unknown, size: number) => {
  const number = Math.max(1, Number(page) || 1);
  return rows.slice((number - 1) * size, number * size);
};

/** Fictitious monthly closing: the same curve as `financial_report`, so both screens tell one story. */
export const closingFor = (month: string) => {
  const key = month.slice(0, 7),
    index = monthKeys(24).indexOf(key),
    f = index < 0 ? 0.3 : curve(index, 24);
  const installments = cents100(9_200_000 * f),
    entries = cents100(2_100_000 * f),
    payouts = cents100((installments + entries) * 0.62);
  const sales = Math.round(60 * f),
    overdue = cents100(1_150_000 * f);
  return {
    month: `${key}-01`,
    installments_cents: installments,
    installments_count: Math.round(installments / 18_000),
    late_charges_cents: cents100(installments * 0.025),
    entries_cents: entries,
    agreements_cents: cents100(300_000 * f),
    payouts_generated_cents: payouts,
    commission_cents: cents100((installments + entries) * 0.05),
    payouts_completed_cents: cents100(payouts * 0.9),
    fees_cents: cents100(1_400_000 + 20_000 * Math.max(index, 0)),
    sales_count: sales,
    sales_cents: sales * 118_000,
    financed_cents: cents100(sales * 118_000 * 1.12),
    overdue_cents: overdue,
    open_cents: overdue * 8,
  };
};

export const FIELD_SELLER_ID = "00000000-0000-4000-8009-000000000008";

export const FIELD_ME = { id: PREVIEW_FIELD_ID, name: "Beatriz Moreira Campos", kind: "coordinator" as const };

/** Values previewRpc computes once and every handler group reads. */
export type PreviewRpcContext = {
  name: string;
  args: Record<string, unknown>;
  scope: string | null;
  networkAdmin: boolean;
  actorId?: string;
  storeFilter: string | null;
  inScope: (row: Row) => boolean;
  mine: (name: string) => Row[];
  liveSales: () => Row[];
  appOf: (sale: Row) => Row | undefined;
  exampleBranch: string;
};

/** A handler group returns undefined when no handler matched the name. */
export type PreviewRpcResult = { data: unknown } | null | undefined;
