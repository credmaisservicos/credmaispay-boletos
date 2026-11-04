import { CalendarDays, Lock, Medal } from "lucide-react";
import { Progress } from "../progress";
import { requireCustomerOverview, openItems } from "@/lib/customer/session";
import { dayLong, localDay, money } from "../format";
import { PaymentHistory } from "./payment-history";

/** Due-date calendar and payment history of the customer (installments, agreement installments and entries). */
export default async function CustomerPaymentsPage() {
  const overview = await requireCustomerOverview();
  const payments = overview.purchases.flatMap((purchase) => [
    ...(purchase.entry_status === "paid" && purchase.entry_cents > 0 ? [{ key: `${purchase.sale_id}-e`, at: purchase.entry_paid_at ?? purchase.created_at, label: "Entrada", saleId: purchase.sale_id, product: purchase.product, cents: purchase.entry_cents, receipt: "entrada=1" }] : []),
    ...purchase.installments.filter((item) => item.status === "paid" && item.paid_at).map((item) => ({ key: `${purchase.sale_id}-${item.number}`, at: item.paid_at!, label: `Parcela ${item.number}/${purchase.installment_count}`, saleId: purchase.sale_id, product: purchase.product, cents: item.paid_amount_cents ?? item.amount_cents, receipt: `parcela=${item.number}` })),
    ...(purchase.agreement?.installments ?? []).filter((item) => item.status === "paid" && item.paid_at).map((item) => ({ key: `${purchase.sale_id}-a${item.number}`, at: item.paid_at!, label: item.is_entry ? "Entrada do acordo" : `Acordo ${item.number}`, saleId: purchase.sale_id, product: purchase.product, cents: item.paid_amount_cents ?? item.amount_cents, receipt: `acordo=${item.number}` })),
  ]).sort((a, b) => b.at.localeCompare(a.at));
  const total = payments.reduce((sum, item) => sum + Number(item.cents), 0);
  const monthTotals = new Map<string, number>();
  for (const payment of payments) monthTotals.set(localDay(payment.at).slice(0, 7), (monthTotals.get(localDay(payment.at).slice(0, 7)) ?? 0) + Number(payment.cents));
  const months = [...monthTotals.entries()].sort((a, b) => a[0].localeCompare(b[0])).slice(-12);
  const maxMonth = Math.max(1, ...months.map(([, cents]) => cents));
  const paidInstallments = overview.purchases.flatMap((purchase) => purchase.installments.filter((item) => item.status === "paid" && item.paid_at));
  const onTime = paidInstallments.filter((item) => localDay(item.paid_at!) <= item.due_on).length;
  const badges = [
    { done: paidInstallments.length >= 1, label: "Primeiro pagamento" },
    { done: onTime >= 3, label: "3 parcelas em dia" },
    { done: onTime >= 6, label: "6 parcelas em dia" },
    { done: overview.purchases.some((purchase) => purchase.status !== "cancelled" && purchase.installments.every((item) => item.status === "paid" || item.status === "cancelled")), label: "Compra quitada" },
    { done: paidInstallments.length > 0 && onTime === paidInstallments.length, label: "Sempre em dia" },
  ];
  const dueByMonth = new Map<string, ReturnType<typeof openItems>>();
  for (const item of openItems(overview)) dueByMonth.set(item.due_on.slice(0, 7), [...(dueByMonth.get(item.due_on.slice(0, 7)) ?? []), item]);
  const monthName = (month: string) => new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-15T12:00:00Z`));
  const purchases = overview.purchases.filter((purchase) => payments.some((item) => item.saleId === purchase.sale_id)).map((purchase) => ({ id: purchase.sale_id, product: purchase.product }));
  return <>
    <h1 className="capp-title">Pagamentos</h1>
    <section className="capp-card">
      <div className="capp-card-head"><CalendarDays size={18} /><h2>Calendário de vencimentos</h2></div>
      {dueByMonth.size === 0 ? <p className="capp-muted">Nenhuma parcela a vencer.</p> : [...dueByMonth.entries()].map(([month, items]) => <div key={month} className="capp-list">
        <div className="capp-split"><strong>{monthName(month)}</strong><span>{money(items.reduce((sum, item) => sum + Number(item.amount_cents), 0))}</span></div>
        {items.map((item) => <div key={item.key} className="capp-row">
          <span className="capp-row-icon"><CalendarDays size={18} /></span>
          <span className="capp-row-main"><strong>{dayLong(item.due_on)}</strong><small>{item.label} · {item.purchase.product}</small></span>
          <span className="capp-split">{item.late && <span className="capp-pill is-bad">Em atraso</span>}<strong>{money(item.amount_cents)}</strong></span>
        </div>)}
      </div>)}
      <a className="capp-button is-secondary" href="/api/cliente/calendario">Adicionar à agenda do celular</a>
    </section>
    <section className="capp-hero is-good"><span>Total pago</span><strong>{money(total)}</strong><small>{payments.length} pagamento(s) registrado(s)</small></section>
    {payments.length > 0 && <section className="capp-card">
      <h2 className="capp-form-title">Pagamentos por mês</h2>
      <div className="capp-month-bars" role="list" aria-label="Total pago por mês">{months.map(([month, cents]) => <div key={month} role="listitem" title={money(cents)}><span aria-hidden="true" style={{ height: `${Math.max(4, Math.round(cents / maxMonth * 100))}%` }} /><small><span className="sr-only">{monthName(month)}: {money(cents)}</span><span aria-hidden="true">{month.slice(5)}/{month.slice(2, 4)}</span></small></div>)}</div>
    </section>}
    {paidInstallments.length > 0 && <section className="capp-card">
      <h2 className="capp-form-title">Sua pontualidade</h2>
      <p className="capp-muted">{onTime} de {paidInstallments.length} parcela(s) pagas até o vencimento.</p>
      <Progress large value={onTime} max={paidInstallments.length} text={`${onTime} de ${paidInstallments.length} pagas em dia`} />
      <div className="capp-badges">{badges.map((badge) => <span key={badge.label} className={badge.done ? "is-done" : ""}>{badge.done ? <Medal size={14} className="inline" aria-hidden /> : <Lock size={14} className="inline" aria-hidden />} {badge.label}<span className="sr-only">{badge.done ? " (conquistado)" : " (ainda não)"}</span></span>)}</div>
    </section>}
    {payments.length === 0 ? <p className="capp-muted">Nenhum pagamento registrado ainda.</p>
      : <PaymentHistory payments={payments.map(({ at, ...item }) => ({ ...item, day: localDay(at) }))} purchases={purchases} today={overview.today} />}
  </>;
}
