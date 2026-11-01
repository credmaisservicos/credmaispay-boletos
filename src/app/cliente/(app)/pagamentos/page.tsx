import { CheckCircle2 } from "lucide-react";
import { loadCustomerOverview } from "@/lib/customer/session";
import { dayLong, localDay, money } from "../format";

/** Payment history of the customer (installments, agreement installments and entries). */
export default async function CustomerPaymentsPage() {
  const overview = (await loadCustomerOverview())!;
  const payments = overview.purchases.flatMap((purchase) => [
    ...(purchase.entry_status === "paid" && purchase.entry_cents > 0 ? [{ key: `${purchase.sale_id}-e`, at: purchase.created_at, label: "Entrada", product: purchase.product, cents: purchase.entry_cents }] : []),
    ...purchase.installments.filter((item) => item.status === "paid" && item.paid_at).map((item) => ({ key: `${purchase.sale_id}-${item.number}`, at: item.paid_at!, label: `Parcela ${item.number}/${purchase.installment_count}`, product: purchase.product, cents: item.paid_amount_cents ?? item.amount_cents })),
    ...(purchase.agreement?.installments ?? []).filter((item) => item.status === "paid" && item.paid_at).map((item) => ({ key: `${purchase.sale_id}-a${item.number}`, at: item.paid_at!, label: item.is_entry ? "Entrada do acordo" : `Acordo ${item.number}`, product: purchase.product, cents: item.amount_cents })),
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
  return <>
    <h1 className="capp-title">Pagamentos</h1>
    <section className="capp-hero is-good"><span>Total pago</span><strong>{money(total)}</strong><small>{payments.length} pagamento(s) registrado(s)</small></section>
    {payments.length > 0 && <section className="capp-card">
      <h2 className="capp-form-title">Pagamentos por mês</h2>
      <div className="capp-month-bars">{months.map(([month, cents]) => <div key={month} title={money(cents)}><span style={{ height: `${Math.max(4, Math.round(cents / maxMonth * 100))}%` }} /><small>{month.slice(5)}/{month.slice(2, 4)}</small></div>)}</div>
    </section>}
    {paidInstallments.length > 0 && <section className="capp-card">
      <h2 className="capp-form-title">Sua pontualidade</h2>
      <p className="capp-muted">{onTime} de {paidInstallments.length} parcela(s) pagas até o vencimento.</p>
      <div className="capp-progress is-large"><span style={{ width: `${Math.round(onTime / paidInstallments.length * 100)}%` }} /></div>
      <div className="capp-badges">{badges.map((badge) => <span key={badge.label} className={badge.done ? "is-done" : ""}>{badge.done ? "🏅" : "🔒"} {badge.label}</span>)}</div>
    </section>}
    {payments.length === 0 && <p className="capp-muted">Nenhum pagamento registrado ainda.</p>}
    <div className="capp-list">{payments.map((item) => <div key={item.key} className="capp-row">
      <span className="capp-row-icon is-good"><CheckCircle2 size={18} /></span>
      <span className="capp-row-main"><strong>{item.label}</strong><small>{item.product} · {dayLong(localDay(item.at))}</small></span>
      <strong>{money(item.cents)}</strong>
    </div>)}</div>
  </>;
}
