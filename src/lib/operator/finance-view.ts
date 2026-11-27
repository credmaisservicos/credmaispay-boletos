// Pure rules shared by the collection and finance screens of the operator panel (money in integer cents).

/** Whole days from `from` to `to` (both YYYY-MM-DD). */
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000);

/** Moves a YYYY-MM month by `delta` months. */
export function shiftMonth(month: string, delta: number) {
  const date = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1 + delta, 1, 12));
  return date.toISOString().slice(0, 7);
}

/** Percent change from `previous` to `current`, rounded; null when there is nothing to compare with. */
export function variationPercent(current: number, previous: number) {
  return previous > 0 ? Math.round((current - previous) / previous * 100) : null;
}

type ClosingReceipts = { installments_cents: number; entries_cents: number; agreements_cents: number; asaas_refunds_cents?: number };
export const closingReceivedCents = (closing: ClosingReceipts) =>
  Number(closing.installments_cents) + Number(closing.entries_cents) + Number(closing.agreements_cents) - Number(closing.asaas_refunds_cents ?? 0);

export const closingResultCents = (closing: ClosingReceipts & { payouts_generated_cents: number; fees_cents: number }) =>
  closingReceivedCents(closing) - Number(closing.payouts_generated_cents) + Number(closing.fees_cents);

export type CollectionReason = "quebrada" | "hoje" | "nunca" | "antes";
export const COLLECTION_REASONS: Record<CollectionReason, string> = { quebrada: "Promessa não cumprida", hoje: "Promessa para hoje", nunca: "Nunca contatado", antes: "Já contatado antes" };

/** Why a customer is on today's collection list. Same order of priority as the database queue. */
export function collectionReason(row: { broken_promise: boolean; promised_on: string | null; last_contact_at: string | null }, today: string): CollectionReason {
  if (row.broken_promise) return "quebrada";
  if (row.promised_on === today) return "hoje";
  return row.last_contact_at ? "antes" : "nunca";
}

export const isCollectionReason = (value: unknown): value is CollectionReason => typeof value === "string" && Object.hasOwn(COLLECTION_REASONS, value);

/** Waiting time of a reconciliation item: today or yesterday, up to a week, older (no date counts as the oldest). */
export function reconciliationAge(happenedAt: string | null, now: number): "recente" | "semana" | "antigo" {
  if (!happenedAt) return "antigo";
  const days = (now - Date.parse(happenedAt)) / 86_400_000;
  return days <= 2 ? "recente" : days <= 7 ? "semana" : "antigo";
}

/** Sums `{ due_on, amount_cents }` rows per day, for `length` days starting at `from` (YYYY-MM-DD). */
export function dueDays(rows: { due_on: string; amount_cents: number }[], from: string, length: number) {
  const totals = new Map<string, { count: number; cents: number }>();
  for (const row of rows) { const entry = totals.get(row.due_on) ?? { count: 0, cents: 0 }; entry.count += 1; entry.cents += Number(row.amount_cents); totals.set(row.due_on, entry); }
  return Array.from({ length }, (_, index) => {
    const key = new Date(Date.parse(`${from}T12:00:00Z`) + index * 86_400_000).toISOString().slice(0, 10);
    return { key, ...(totals.get(key) ?? { count: 0, cents: 0 }) };
  });
}
