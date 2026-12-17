/** Standard portfolio indicators for the board (docs/arquitetura/setores.md, item "Indicadores padrão"). Pure functions over query rows. */

export type FirstInstallment = { sale_id: string; store_id: string; due_on: string; status: string; paid_at: string | null; amount_cents: number };
export type OpenInstallment = { due_on: string; amount_cents: number };

const DAY = 86_400_000;
const days = (from: string, to: string) => Math.floor((Date.parse(`${to.slice(0, 10)}T00:00:00Z`) - Date.parse(`${from.slice(0, 10)}T00:00:00Z`)) / DAY);

/**
 * First payment default (FPD) at `grace` days: a first installment that matured at least `grace` days ago
 * and was not paid within `grace` days of its due date. Cancelled installments do not count.
 */
export function isFirstPaymentDefault(item: FirstInstallment, today: string, grace = 30) {
  if (item.status === "cancelled" || days(item.due_on, today) < grace) return null;
  return !item.paid_at || days(item.due_on, item.paid_at) > grace;
}

export type RateRow = { key: string; total: number; defaults: number; rate: number };

/** FPD grouped by a key (sale month, store); only matured first installments enter the base. */
export function fpdBy(items: FirstInstallment[], today: string, key: (item: FirstInstallment) => string, grace = 30): RateRow[] {
  const groups = new Map<string, { total: number; defaults: number }>();
  for (const item of items) {
    const result = isFirstPaymentDefault(item, today, grace);
    if (result === null) continue;
    const group = groups.get(key(item)) ?? { total: 0, defaults: 0 };
    group.total += 1;
    if (result) group.defaults += 1;
    groups.set(key(item), group);
  }
  return [...groups].map(([name, group]) => ({ key: name, ...group, rate: group.total ? group.defaults / group.total : 0 }));
}

export const AGING_BUCKETS = [
  { key: "1-15", label: "1 a 15 dias", from: 1, to: 15 },
  { key: "16-30", label: "16 a 30 dias", from: 16, to: 30 },
  { key: "31-60", label: "31 a 60 dias", from: 31, to: 60 },
  { key: "61-90", label: "61 a 90 dias", from: 61, to: 90 },
  { key: "90+", label: "Acima de 90 dias", from: 91, to: Infinity },
] as const;

/** Open overdue installments by days late; money stays in integer cents. */
export function agingBuckets(items: OpenInstallment[], today: string) {
  const rows = AGING_BUCKETS.map((bucket) => ({ ...bucket, count: 0, cents: 0 }));
  for (const item of items) {
    const late = days(item.due_on, today);
    const row = rows.find((bucket) => late >= bucket.from && late <= bucket.to);
    if (row) { row.count += 1; row.cents += item.amount_cents; }
  }
  return rows;
}

/** Credit SLA: share of submitted applications whose first decision came within `targetMinutes`, and the median wait. */
export function creditSla(submissions: { id: string; submitted_at: string | null }[], decisions: { application_id: string; created_at: string }[], targetMinutes = 120) {
  const first = new Map<string, number>();
  for (const decision of decisions) {
    const at = Date.parse(decision.created_at);
    const known = first.get(decision.application_id);
    if (known === undefined || at < known) first.set(decision.application_id, at);
  }
  const waits = submissions.flatMap((item) => {
    const decided = first.get(item.id);
    return item.submitted_at && decided !== undefined && decided >= Date.parse(item.submitted_at) ? [(decided - Date.parse(item.submitted_at)) / 60_000] : [];
  }).sort((a, b) => a - b);
  const within = waits.filter((minutes) => minutes <= targetMinutes).length;
  return {
    decided: waits.length,
    withinTarget: within,
    rate: waits.length ? within / waits.length : null,
    medianMinutes: waits.length ? Math.round(waits[Math.floor((waits.length - 1) / 2)]) : null,
  };
}
