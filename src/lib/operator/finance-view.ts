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

export type FinanceCompositionInput = {
  installmentsCents: number | null;
  agreementsCents: number | null;
  entriesCents: number | null;
};

export function financeComposition(input: FinanceCompositionInput) {
  const items = [
    { label: "Parcelas", cents: input.installmentsCents == null ? null : Number(input.installmentsCents) },
    { label: "Acordos", cents: input.agreementsCents == null ? null : Number(input.agreementsCents) },
    { label: "Entradas", cents: input.entriesCents == null ? null : Number(input.entriesCents) },
  ];
  return { items, total: items.every((item) => item.cents != null) ? items.reduce((sum, item) => sum + item.cents!, 0) : null };
}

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

/** Fills days without installments in the agenda's daily totals. */
export function dueDays(rows: { due_on: string; installment_count: number; amount_cents: number }[], from: string, length: number) {
  const totals = new Map(rows.map((row) => [row.due_on, {
    count: Number(row.installment_count),
    cents: Number(row.amount_cents),
  }]));
  return Array.from({ length }, (_, index) => {
    const key = new Date(Date.parse(`${from}T12:00:00Z`) + index * 86_400_000).toISOString().slice(0, 10);
    return { key, ...(totals.get(key) ?? { count: 0, cents: 0 }) };
  });
}

/** Calendar windows include the first day. Work in calendar dates, independent of the host's timezone. */
export function forecastWindow(today: string, length: 7 | 30) {
  const end = new Date(Date.parse(today + "T12:00:00Z") + (length - 1) * 86_400_000);
  return { from: today, to: end.toISOString().slice(0, 10), length };
}

export function forecastSeries(response: { data: unknown; error: unknown }, period: ReturnType<typeof forecastWindow>) {
  if (response.error || !Array.isArray(response.data)) return null;
  const seen = new Set<string>();
  const safe = (v: unknown) => (typeof v === "number" || (typeof v === "string" && /^\d+$/.test(v))) &&
    Number.isSafeInteger(Number(v)) && Number(v) >= 0;
  for (const row of response.data) {
    if (!row || typeof row.due_on !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(row.due_on) ||
        row.due_on < period.from || row.due_on > period.to || seen.has(row.due_on) ||
        !safe(row.installment_count) || !safe(row.amount_cents)) return null;
    seen.add(row.due_on);
  }
  const daily = dueDays(response.data, period.from, period.length);
  if (daily.filter(item => seen.has(item.key)).length !== seen.size) return null;
  const cents = daily.reduce((sum, item) => sum + item.cents, 0);
  const count = daily.reduce((sum, item) => sum + item.count, 0);
  if (!Number.isSafeInteger(cents) || !Number.isSafeInteger(count)) return null;
  return { daily, cents, count, peak: Math.max(1, ...daily.map(item => item.cents)) };
}
