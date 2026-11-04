import Link from "next/link";
import { ChevronRight, Medal, ShoppingBag, Store } from "lucide-react";
import { Progress } from "../progress";
import { requireCustomerOverview, type CustomerPurchase } from "@/lib/customer/session";
import { dayLong, localDay, money } from "../format";

const openOf = (purchase: CustomerPurchase) => purchase.installments.filter((item) => item.status !== "paid" && item.status !== "cancelled" && !item.renegotiated);
const isDone = (purchase: CustomerPurchase) => openOf(purchase).length === 0 && purchase.status !== "cancelled";

/** Every purchase of the customer, in all stores: open ones first, paid-off ones in their own section. */
export default async function CustomerPurchasesPage() {
  const overview = await requireCustomerOverview();
  const done = overview.purchases.filter(isDone);
  const active = overview.purchases.filter((purchase) => !isDone(purchase));
  const card = (purchase: CustomerPurchase) => {
    const paid = purchase.installments.filter((item) => item.status === "paid").length;
    const open = openOf(purchase);
    const lateCount = open.filter((item) => item.due_on < overview.today).length;
    const finished = isDone(purchase);
    const total = Number(purchase.entry_cents) + Number(purchase.total_installments_cents);
    const paidCents = (purchase.entry_status === "paid" ? Number(purchase.entry_cents) : 0)
      + purchase.installments.filter((item) => item.status === "paid").reduce((sum, item) => sum + Number(item.paid_amount_cents ?? item.amount_cents), 0)
      + (purchase.agreement?.installments ?? []).filter((item) => item.status === "paid").reduce((sum, item) => sum + Number(item.paid_amount_cents ?? item.amount_cents), 0);
    return <Link key={purchase.sale_id} href={`/cliente/compras/${purchase.sale_id}`} className="capp-card capp-purchase">
      <div className="capp-purchase-head">
        <span className="capp-row-icon"><ShoppingBag size={18} /></span>
        <div><strong>{purchase.product}</strong><small><Store size={12} className="inline" /> {purchase.store} · {dayLong(localDay(purchase.created_at))}</small></div>
        <ChevronRight size={18} className="capp-chevron" />
      </div>
      <Progress value={paid} max={purchase.installment_count} text={`${paid} de ${purchase.installment_count} pagas`} />
      <div className="capp-split"><span>{paid} de {purchase.installment_count} pagas</span>
        {purchase.status === "cancelled" ? <span className="capp-pill">Cancelada</span> : finished ? <span className="capp-pill is-good">Quitada</span>
          : <strong className={lateCount ? "capp-text-bad" : undefined}>{money(open.reduce((sum, item) => sum + Number(item.updated_cents ?? item.amount_cents), 0))} em aberto</strong>}</div>
      <div className="capp-grid">
        <div><span>Total pago</span><strong>{money(paidCents)}</strong></div>
        <div><span>Total da compra</span><strong>{money(total)}</strong></div>
      </div>
      {lateCount > 0 && <span className="capp-pill is-bad">{lateCount} em atraso</span>}
      {finished && <span className="capp-seal"><Medal size={14} className="inline" aria-hidden /> Compra quitada · bom pagador</span>}
    </Link>;
  };
  return <>
    <h1 className="capp-title">Minhas compras</h1>
    {overview.purchases.length === 0 && <div className="capp-empty"><span><ShoppingBag size={30} aria-hidden /></span><strong>Nenhuma compra ainda</strong><small>Suas compras no crediário CredMaisPay aparecem aqui.</small></div>}
    {active.length > 0 && <div className="capp-list">{active.map(card)}</div>}
    {done.length > 0 && <section className="capp-section">
      <div className="capp-section-head"><h2>Compras quitadas</h2><span className="capp-muted">{done.length}</span></div>
      <div className="capp-list">{done.map(card)}</div>
    </section>}
  </>;
}
