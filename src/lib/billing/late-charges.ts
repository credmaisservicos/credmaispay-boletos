/**
 * Late charges on an installment paid after the due date: a fine (multa) once plus simple monthly
 * interest (juros de mora) prorated per day, both on the installment amount. Same formula as
 * private.late_charges_cents in the database (keep both in sync). Integers only: cents and basis points.
 */
export type CollectionPolicy = { lateFeeBps: number; lateInterestMonthlyBps: number; holidays?: string[] };

const roundDiv = (numerator: number, denominator: number) => Math.floor((2 * numerator + denominator) / (2 * denominator));

const dayNumber = (day: string) => Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10))) / 86_400_000;

export function effectiveDueOn(dueOn: string, policy: CollectionPolicy) {
  const date = new Date(dayNumber(dueOn) * 86_400_000);
  if (!Number.isFinite(date.getTime())) return dueOn;
  let day = dueOn;
  while (date.getUTCDay() === 0 || date.getUTCDay() === 6 || policy.holidays?.includes(day)) {
    date.setUTCDate(date.getUTCDate() + 1);
    day = date.toISOString().slice(0, 10);
  }
  return day;
}

export function lateChargesCents(amountCents: number, dueOn: string, onDay: string, policy: CollectionPolicy) {
  const days = dayNumber(onDay) - dayNumber(effectiveDueOn(dueOn, policy));
  if (days <= 0) return 0;
  return roundDiv(amountCents * policy.lateFeeBps, 10_000) + roundDiv(amountCents * policy.lateInterestMonthlyBps * days, 300_000);
}

/** Policy from a platform_settings row (defaults match the database defaults). */
type LateRates = { late_fee_bps?: number | null; late_interest_monthly_bps?: number | null };

export function readCollectionPolicy(row: (LateRates & { holidays?: string[] }) | null | undefined, sale?: LateRates | null): CollectionPolicy {
  const rates = sale === undefined ? row : sale;
  return {
    lateFeeBps: Number(rates?.late_fee_bps ?? (sale === undefined ? 200 : 0)),
    lateInterestMonthlyBps: Number(rates?.late_interest_monthly_bps ?? (sale === undefined ? 100 : 0)),
    holidays: row?.holidays,
  };
}

export const percentText = (bps: number) => `${(bps / 100).toFixed(2).replace(".", ",").replace(/,00$/, "")}%`;

/** Early reminders: the configured days before the due date plus the day before (mirrors private.before_reminder_days). */
export const beforeReminderDays = (days: number) => days > 1 ? [days, 1] : days === 1 ? [1] : [];

/** Reminder kind label: due, before_N, overdue_N. */
export function reminderKindLabel(kind: string) {
  if (kind === "due") return "No vencimento";
  const before = /^before_(\d+)$/.exec(kind);
  if (before) return `${before[1]} dia(s) antes`;
  const overdue = /^overdue_(\d+)$/.exec(kind);
  if (overdue) return `${overdue[1]} dia(s) de atraso`;
  return kind;
}
