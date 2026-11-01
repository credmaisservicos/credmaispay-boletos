/**
 * Late charges on an installment paid after the due date: a fine (multa) once plus simple monthly
 * interest (juros de mora) prorated per day, both on the installment amount. Same formula as
 * private.late_charges_cents in the database (keep both in sync). Integers only: cents and basis points.
 */
export type CollectionPolicy = { lateFeeBps: number; lateInterestMonthlyBps: number };

const roundDiv = (numerator: number, denominator: number) => Math.floor((2 * numerator + denominator) / (2 * denominator));

const dayNumber = (day: string) => Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10))) / 86_400_000;

export function lateChargesCents(amountCents: number, dueOn: string, onDay: string, policy: CollectionPolicy) {
  const days = dayNumber(onDay) - dayNumber(dueOn);
  if (days <= 0) return 0;
  return roundDiv(amountCents * policy.lateFeeBps, 10_000) + roundDiv(amountCents * policy.lateInterestMonthlyBps * days, 300_000);
}

/** Policy from a platform_settings row (defaults match the database defaults). */
export function readCollectionPolicy(row: { late_fee_bps?: number | null; late_interest_monthly_bps?: number | null } | null | undefined): CollectionPolicy {
  return { lateFeeBps: Number(row?.late_fee_bps ?? 200), lateInterestMonthlyBps: Number(row?.late_interest_monthly_bps ?? 100) };
}

export const percentText = (bps: number) => `${(bps / 100).toFixed(2).replace(".", ",").replace(/,00$/, "")}%`;

/** Reminder kind label: due, before_N, overdue_N. */
export function reminderKindLabel(kind: string) {
  if (kind === "due") return "No vencimento";
  const before = /^before_(\d+)$/.exec(kind);
  if (before) return `${before[1]} dia(s) antes`;
  const overdue = /^overdue_(\d+)$/.exec(kind);
  if (overdue) return `${overdue[1]} dia(s) de atraso`;
  return kind;
}
