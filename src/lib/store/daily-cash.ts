import { todayInBrazil } from "@/lib/ui/labels";
import { storeFilterDay } from "@/lib/store/list-filters";

type Total = { count: number; amount_cents: number };
type ByMethod = Total & { method: "bank" | "manual" | "other" };
type RetailByMethod = Total & { method: "cash" | "pix" | "debit_card" | "credit_card" };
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
  retail_sales?: Total & { methods: RetailByMethod[] };
};

export const PAID_METHOD_LABELS: Record<ByMethod["method"], string> = {
  bank: "Pix/boleto (Asaas)",
  manual: "Baixa manual",
  other: "Sem forma registrada",
};

export const RETAIL_METHOD_LABELS: Record<RetailByMethod["method"], string> = {
  cash: "Dinheiro",
  pix: "Pix",
  debit_card: "Cartão de débito",
  credit_card: "Cartão de crédito",
};

/** The requested day (YYYY-MM-DD, not in the future), or today in Brazil. */
export function cashDay(value?: string | null) {
  const today = todayInBrazil();
  const day = storeFilterDay(value ?? undefined);
  return !day || day > today ? today : day;
}

export const shiftDay = (day: string, days: number) => new Date(Date.parse(`${day}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

export function financePeriod(query: { de?: string; ate?: string; dia?: string }, today: string) {
  const currentMonth = { from: `${today.slice(0, 7)}-01`, to: today, invalid: false };
  if (query.de === undefined && query.ate === undefined && query.dia === undefined) return currentMonth;
  const requestedFrom = query.de ?? query.dia;
  const requestedTo = query.ate ?? query.dia;
  const from = storeFilterDay(typeof requestedFrom === "string" ? requestedFrom : undefined);
  const to = storeFilterDay(typeof requestedTo === "string" ? requestedTo : undefined);
  if (!from || !to || from > to || to > today) return { ...currentMonth, invalid: true };
  const duration = Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;
  if (!storeFilterDay(shiftDay(from, -duration))) return { ...currentMonth, invalid: true };
  return { from, to, invalid: false };
}

/** Staff accounts may have no display name: show the part before the @, never the full e-mail. */
export const sellerName = (name: string) => name.includes("@") ? name.split("@")[0] : name;

export const sumTotals = (rows: Total[]) => rows.reduce((sum, row) => ({ count: sum.count + Number(row.count), amount_cents: sum.amount_cents + Number(row.amount_cents) }), { count: 0, amount_cents: 0 });
