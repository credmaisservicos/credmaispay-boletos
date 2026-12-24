import "server-only";
import { effectiveDueOn, readCollectionPolicy } from "../../billing/late-charges";
import { type PreviewRpcContext, type Row, brazilDay, cents, table, today } from "./shared";

/** Preview counterpart of the operator ledger. Sale entries are a separate series. */
export function previewReceivables(ctx: PreviewRpcContext) {
  const { args, inScope, appOf } = ctx;
  const day = String(args.p_today ?? today());
  const query = String(args.p_query ?? "").slice(0, 100).toLocaleLowerCase("pt-BR");
  const calendar = readCollectionPolicy({ holidays: table("holidays").map((r) => String(r.day)) });
  const base: Row[] = table("installments").filter((r) => !r.agreement_id).map((r) => ({ ...r, kind: "installment" }));
  for (const item of table("agreement_installments")) {
    const agreement = table("agreements").find((a) => a.id === item.agreement_id && a.store_id === item.store_id);
    if (!agreement || (item.status !== "paid" && agreement.status !== "active")) continue;
    base.push({ ...item, kind: item.is_entry ? "agreement_entry" : "agreement", sale_id: agreement.sale_id, installment_number: item.number });
  }
  const rows: Row[] = [];
  for (const row of base) {
    if (!inScope(row) || row.status === "cancelled") continue;
    const paid = row.status === "paid";
    const periodDay = paid ? (row.paid_at ? brazilDay(row.paid_at) : "") : effectiveDueOn(String(row.due_on), calendar);
    if ((args.p_from && periodDay < String(args.p_from)) || (args.p_to && periodDay > String(args.p_to))) continue;
    if (query) {
      const sale = table("sales").find((r) => r.id === row.sale_id);
      const app = sale && appOf(sale);
      const customer = table("customers").find((r) => r.id === app?.customer_id);
      const store = table("stores").find((r) => r.id === row.store_id);
      if (![app?.protocol, customer?.full_name, store?.name].some((s) => typeof s === "string" && s.toLocaleLowerCase("pt-BR").includes(query))) continue;
    }
    rows.push({ ...row, view: paid ? "pagos" : periodDay < day ? "atrasados" : "proximos", period_day: periodDay,
      amount_cents: paid ? row.paid_amount_cents ?? row.amount_cents : row.amount_cents });
  }
  return rows;
}

export function previewReceivableResult(ctx: PreviewRpcContext) {
  const items = previewReceivables(ctx);
  if (ctx.name === "operator_receivable_calendar") {
    const days = new Map<string, Row[]>();
    for (const row of items.filter((r) => r.view === "proximos")) {
      const key = String(row.period_day);
      days.set(key, [...(days.get(key) ?? []), row]);
    }
    return { data: [...days].sort(([a], [b]) => a.localeCompare(b)).map(([due_on, list]) =>
      ({ due_on, installment_count: list.length, amount_cents: cents(list) })) };
  }
  const groups = new Map<string, Row[]>();
  for (const row of items) {
    const key = `${row.store_id}|${row.view}`;
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  const summary = [...groups.values()].map((list) => ({
    store_id: list[0].store_id, view: list[0].view, installment_count: list.length, amount_cents: cents(list),
  }));
  if (ctx.name === "operator_receivables_summary") return { data: summary };
  const view = String(ctx.args.p_filter).split(":")[1];
  const rows = items.filter((row) => row.view === view).sort((a, b) => {
    const cmp = String(a.period_day).localeCompare(String(b.period_day));
    return (view === "pagos" ? -cmp : cmp) || String(a.id).localeCompare(String(b.id));
  });
  const page = Math.min(Math.max(1, Number(ctx.args.p_page) || 1), Math.max(1, Math.ceil(rows.length / 50)));
  return { data: { page, summary, total: rows.length, rows: rows.slice((page - 1) * 50, page * 50) } };
}
