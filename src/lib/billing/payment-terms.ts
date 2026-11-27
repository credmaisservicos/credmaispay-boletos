export const PAYMENT_FREQUENCIES = ["monthly", "weekly", "fortnightly"] as const;

export type PaymentFrequency = (typeof PAYMENT_FREQUENCIES)[number];

export const DEFAULT_PAYMENT_RATES_BPS: Record<PaymentFrequency, number> = {
  monthly: 1299,
  weekly: 999,
  fortnightly: 899,
};

export const PAYMENT_FREQUENCY_LABELS: Record<PaymentFrequency, string> = {
  monthly: "Mensal",
  weekly: "Semanal",
  fortnightly: "Quinzenal (a cada 15 dias)",
};

/** Label for a frequency read from untyped query results; unknown values show as a dash. */
export function frequencyLabel(value: unknown) {
  return isPaymentFrequency(value) ? PAYMENT_FREQUENCY_LABELS[value] : "—";
}

export function isPaymentFrequency(value: unknown): value is PaymentFrequency {
  return typeof value === "string" && PAYMENT_FREQUENCIES.includes(value as PaymentFrequency);
}

/** A few representative installment counts, including the configured limit. */
export function installmentCounts(max: number) {
  return [...new Set([1, 2, 3, 6, 10, 12, 18, 24, 36, 48, max])].filter(count => count >= 1 && count <= max).sort((a, b) => a - b);
}

export function formatInstallmentBreakdown(count: number | null | undefined, totalCents: number | null | undefined, money: (cents: number) => string) {
  if (typeof count !== "number" || !Number.isInteger(count) || count < 1
    || typeof totalCents !== "number" || !Number.isSafeInteger(totalCents) || totalCents < count) return "—";
  const base = Math.floor(totalCents / count);
  const extra = totalCents % count;
  if (!extra) return `${count}x de ${money(base)}`;
  const first = extra === 1 ? "1ª" : `${extra} primeiras`;
  return `${first} de ${money(base + 1)} e ${count - extra} de ${money(base)}`;
}

export function calculateInstallmentTerms({
  saleAmountCents,
  entryCents,
  count,
  rateBps,
}: {
  saleAmountCents: number;
  entryCents: number;
  count: number;
  rateBps: number;
}) {
  if (!Number.isSafeInteger(saleAmountCents) || saleAmountCents <= 0
    || !Number.isSafeInteger(entryCents) || entryCents < 0 || entryCents >= saleAmountCents
    || !Number.isInteger(count) || count < 1 || count > 48
    || !Number.isInteger(rateBps) || rateBps < 0 || rateBps > 10000) {
    throw new Error("As condições do parcelamento são inválidas.");
  }

  const surchargePerInstallmentCents = Math.round(saleAmountCents * rateBps / 10000);
  const principalCents = saleAmountCents - entryCents;
  const totalCents = principalCents + surchargePerInstallmentCents * count;

  return {
    surchargePerInstallmentCents,
    totalCents,
    installmentCents: Math.ceil(totalCents / count),
  };
}

export function addPaymentDays(date: Date, days: number) {
  const result = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + days));
  return result.toISOString().slice(0, 10);
}

export function monthlyDueDate(firstDueOn: string, offset: number) {
  const first = new Date(`${firstDueOn}T00:00:00.000Z`);
  const firstDay = first.getUTCDate();
  const monthStart = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + offset, 1));
  const daysInMonth = new Date(Date.UTC(monthStart.getUTCFullYear(), monthStart.getUTCMonth() + 1, 0)).getUTCDate();
  return new Date(Date.UTC(monthStart.getUTCFullYear(), monthStart.getUTCMonth(), Math.min(firstDay, daysInMonth))).toISOString().slice(0, 10);
}

/** Installment limit of a store, same rule as private.store_max_installments (segment limit, else the platform one). */
export function storeMaxInstallments(settings: { max_installments?: number | null; max_installments_by_segment?: unknown } | null | undefined, segment?: string | null) {
  const bySegment = (settings?.max_installments_by_segment ?? {}) as Record<string, unknown>;
  const value = Number((segment && bySegment[segment]) ?? settings?.max_installments ?? 12);
  return Number.isInteger(value) && value > 0 ? value : 12;
}
