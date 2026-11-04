import { todayInBrazil } from "@/lib/ui/labels";

type Total = { count: number; amount_cents: number };
type ByMethod = Total & { method: "bank" | "manual" | "other" };
export type DailyCash = {
  day: string;
  sales: Total & { entry_cents: number };
  entries: ByMethod[];
  installments: ByMethod[];
  agreement_installments: Total;
  cancellations: Total;
  payouts_created: Total;
  payouts_completed: Total;
  sellers: (Total & { name: string })[];
};

export const PAID_METHOD_LABELS: Record<ByMethod["method"], string> = {
  bank: "Pix/boleto (CredMaisPay Bank)",
  manual: "Baixa manual",
  other: "Sem forma registrada",
};

/** The requested day (YYYY-MM-DD, not in the future), or today in Brazil. */
export function cashDay(value?: string | null) {
  const today = todayInBrazil();
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value > today) return today;
  // Rejects impossible dates such as 2026-02-31 (they would not round-trip).
  return !Number.isNaN(Date.parse(`${value}T12:00:00Z`)) && shiftDay(value, 0) === value ? value : today;
}

export const shiftDay = (day: string, days: number) => new Date(Date.parse(`${day}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** Staff accounts may have no display name: show the part before the @, never the full e-mail. */
export const sellerName = (name: string) => name.includes("@") ? name.split("@")[0] : name;

export const sumTotals = (rows: Total[]) => rows.reduce((sum, row) => ({ count: sum.count + Number(row.count), amount_cents: sum.amount_cents + Number(row.amount_cents) }), { count: 0, amount_cents: 0 });
