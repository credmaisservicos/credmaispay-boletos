// Filters and totals of the consolidated units view (owner_units_summary). Days are America/Sao_Paulo calendar days.
const dayFormat = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" });
export const saoPauloDay = (now = new Date()) => dayFormat.format(now);
const MAX_SPAN_DAYS = 1830;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A real calendar day typed as AAAA-MM-DD (2026-02-30 is not one). */
export function parseDay(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T12:00:00Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value ? null : value;
}
const addDays = (day, n) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const daysBetween = (from, to) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000);

/** Quick periods: this month so far, the previous calendar month, the last 30 days (today included). */
export function quickPeriods(today) {
  const monthStart = `${today.slice(0, 7)}-01`;
  const previousEnd = addDays(monthStart, -1);
  return [
    { key: "mes", label: "Este mês", from: monthStart, to: today },
    { key: "anterior", label: "Mês passado", from: `${previousEnd.slice(0, 7)}-01`, to: previousEnd },
    { key: "30d", label: "Últimos 30 dias", from: addDays(today, -29), to: today },
  ];
}

/**
 * URL filters (?unidade=&de=&ate=). Nothing typed is trusted: the unit must be a uuid, the days real, the range ordered
 * and at most five years. A bad period falls back to this month and says so (`invalid`), never to a silent empty result.
 */
export function readSummaryFilters(params, now = new Date()) {
  const today = saoPauloDay(now);
  const first = (value) => (Array.isArray(value) ? value[0] : value);
  const unit = UUID.test(first(params.unidade) ?? "") ? first(params.unidade).toLowerCase() : null;
  const [month] = quickPeriods(today);
  const fallback = (invalid) => ({ unit, from: month.from, to: month.to, today, invalid });
  const rawFrom = first(params.de) ?? "", rawTo = first(params.ate) ?? "";
  if (!rawFrom && !rawTo) return fallback(null);
  const from = rawFrom ? parseDay(rawFrom) : null, to = rawTo ? parseDay(rawTo) : null;
  if ((rawFrom && !from) || (rawTo && !to)) return fallback("Data inválida. Mostrando este mês.");
  const toDay = to ?? today, fromDay = from ?? addDays(toDay, -29);
  if (fromDay > toDay) return fallback("A data inicial é maior que a final. Mostrando este mês.");
  if (daysBetween(fromDay, toDay) > MAX_SPAN_DAYS) return fallback("O período máximo é de cinco anos. Mostrando este mês.");
  return { unit, from: fromDay, to: toDay, today, invalid: null };
}

/** Address that keeps the filters (links, form and "Tentar de novo"). */
export function summaryHref(filters, overrides = {}) {
  const next = { ...filters, ...overrides };
  const search = new URLSearchParams();
  if (next.unit) search.set("unidade", next.unit);
  search.set("de", next.from);
  search.set("ate", next.to);
  return `/unidades/resumo?${search}`;
}

const FIELDS = ["sales_count", "sales_cents", "sales_cancelled_count", "applications_waiting", "advances_open_count", "advances_open_cents", "advances_completed_count", "advances_completed_cents", "advances_review_count"];
/** Sum of the per-unit rows returned by the database (each already exact in cents); this only adds the units on screen. */
export function summaryTotals(rows) {
  return Object.fromEntries(FIELDS.map((key) => [key, rows.reduce((sum, row) => sum + Number(row[key] ?? 0), 0)]));
}

/** What each figure counts, shown on the screen so no number needs guessing. */
export const SUMMARY_DEFINITIONS = {
  sales: "Vendas concluídas no período, pela data da venda. Vendas canceladas não entram no valor.",
  waiting: "Propostas enviadas que a CredMaisPay ainda não decidiu. É a situação de agora, não depende do período.",
  open: "Antecipações em aprovação, liberadas ou sendo enviadas, situação de agora. É valor previsto, não saldo disponível.",
  completed: "Antecipações enviadas para a conta da loja, pela data em que o envio foi concluído.",
};
