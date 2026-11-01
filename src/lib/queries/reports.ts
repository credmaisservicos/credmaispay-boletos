import "server-only";
import { todayInBrazil } from "@/lib/ui/labels";

export type MonthRow = {
  month: string; installments_received_cents: number; late_charges_cents: number; entries_received_cents: number;
  payouts_generated_cents: number; commission_cents: number; fees_received_cents: number; credmais_revenue_cents: number;
};
export type AgingRow = { store_id: string; store_name: string; current_cents: number; d1_30_cents: number; d31_60_cents: number; d61_90_cents: number; d90_plus_cents: number; overdue_count: number };

export const REPORT_PERIODS = [
  { key: "3", label: "3 meses", months: 3 },
  { key: "6", label: "6 meses", months: 6 },
  { key: "12", label: "12 meses", months: 12 },
  { key: "24", label: "24 meses", months: 24 },
] as const;

/** Period from the URL: first day of the month N-1 months ago until today (Brazil). */
export function reportPeriod(key: string | undefined) {
  const period = REPORT_PERIODS.find((item) => item.key === key) ?? REPORT_PERIODS[2];
  const today = todayInBrazil();
  const start = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - period.months, 1)).toISOString().slice(0, 10);
  return { period, from: start, to: today };
}

/** Numbers come back as strings for bigint columns; normalize every *_cents field. */
export function numericRows<T extends Record<string, unknown>>(rows: unknown): T[] {
  return ((rows ?? []) as Record<string, unknown>[]).map((row) => Object.fromEntries(Object.entries(row).map(([key, value]) => [key, /_cents$|_count$/.test(key) ? Number(value ?? 0) : value])) as T);
}
