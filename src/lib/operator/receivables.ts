/** The three views of the money the network receives: what is due next, what is late and what was paid. */
export const RECEIVABLE_VIEWS = [
  { key: "proximos", filter: "proximas", label: "Próximos pagamentos", empty: "Nenhuma parcela a vencer." },
  { key: "atrasados", filter: "vencidas", label: "Atrasados", empty: "Nenhuma parcela em atraso." },
  { key: "pagos", filter: "pagas", label: "Pagos", empty: "Nenhuma parcela paga ainda." },
] as const;

export type ReceivableView = (typeof RECEIVABLE_VIEWS)[number];
export const receivableView = (key: string | undefined): ReceivableView => RECEIVABLE_VIEWS.find((item) => item.key === key) ?? RECEIVABLE_VIEWS[0];

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** Optional period (YYYY-MM-DD) from the query string; an inverted range is swapped. */
export function receivablePeriod(from: string | null | undefined, to: string | null | undefined) {
  const start = from && DAY.test(from) && !Number.isNaN(Date.parse(from)) ? from : "";
  const end = to && DAY.test(to) && !Number.isNaN(Date.parse(to)) ? to : "";
  return start && end && start > end ? { from: end, to: start } : { from: start, to: end };
}

export type ReceivableSummaryRow = { store_id: string; view: string; installment_count: number; amount_cents: number };
export type ReceivableTotals = Record<ReceivableView["key"], { count: number; cents: number }>;
/** Network totals and one entry per store from operator_receivables_summary rows. */
export function receivableTotals(rows: ReceivableSummaryRow[]) {
  const empty = (): ReceivableTotals => ({ proximos: { count: 0, cents: 0 }, atrasados: { count: 0, cents: 0 }, pagos: { count: 0, cents: 0 } });
  const network = empty();
  const byStore = new Map<string, ReceivableTotals>();
  for (const row of rows) {
    if (!(row.view in network)) continue;
    const key = row.view as ReceivableView["key"];
    const store = byStore.get(row.store_id) ?? empty();
    for (const target of [network, store]) { target[key].count += Number(row.installment_count); target[key].cents += Number(row.amount_cents); }
    byStore.set(row.store_id, store);
  }
  return { network, byStore };
}
