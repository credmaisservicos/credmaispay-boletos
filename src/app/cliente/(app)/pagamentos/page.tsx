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
  return <>
    <h1 className="capp-title">Pagamentos</h1>
    <section className="capp-hero is-good"><span>Total pago</span><strong>{money(total)}</strong><small>{payments.length} pagamento(s) registrado(s)</small></section>
    {payments.length === 0 && <p className="capp-muted">Nenhum pagamento registrado ainda.</p>}
    <div className="capp-list">{payments.map((item) => <div key={item.key} className="capp-row">
      <span className="capp-row-icon is-good"><CheckCircle2 size={18} /></span>
      <span className="capp-row-main"><strong>{item.label}</strong><small>{item.product} · {dayLong(localDay(item.at))}</small></span>
      <strong>{money(item.cents)}</strong>
    </div>)}</div>
  </>;
}
