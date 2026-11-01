import Link from "next/link";
import { Wallet } from "lucide-react";
import { loadCustomerOverview } from "@/lib/customer/session";
import { dayLong, localDay, money } from "../format";

/** Every purchase of the customer, in all stores. */
export default async function CustomerPurchasesPage() {
  const overview = (await loadCustomerOverview())!;
  return <>
    <h1 className="capp-title">Minhas compras</h1>
    {overview.purchases.length === 0 && <p className="capp-muted">Nenhuma compra no crediário ainda.</p>}
    <div className="capp-list">{overview.purchases.map((purchase) => {
      const paid = purchase.installments.filter((item) => item.status === "paid").length;
      const open = purchase.installments.filter((item) => item.status !== "paid" && item.status !== "cancelled" && !item.renegotiated);
      const lateCount = open.filter((item) => item.due_on < overview.today).length;
      return <Link key={purchase.sale_id} href={`/cliente/compras/${purchase.sale_id}`} className="capp-card capp-purchase">
        <div className="capp-card-head"><Wallet size={18} /><h2>{purchase.product}</h2></div>
        <p className="capp-muted">{purchase.store} · comprado em {dayLong(localDay(purchase.created_at))} · protocolo {purchase.protocol}</p>
        <div className="capp-progress" aria-label={`${paid} de ${purchase.installment_count} parcelas pagas`}><span style={{ width: `${Math.round(paid / Math.max(1, purchase.installment_count) * 100)}%` }} /></div>
        <p className="capp-split"><span>{paid} de {purchase.installment_count} pagas</span><strong>{money(open.reduce((sum, item) => sum + (item.updated_cents ?? item.amount_cents), 0))} em aberto</strong></p>
        {purchase.status === "cancelled" ? <span className="capp-pill">Cancelada</span> : lateCount ? <span className="capp-pill is-bad">{lateCount} em atraso</span> : open.length === 0 ? <span className="capp-pill is-good">Quitada</span> : null}
      </Link>;
    })}</div>
  </>;
}
