import Link from "next/link";
import { ChevronRight, ShoppingBag, Store } from "lucide-react";
import { loadCustomerOverview } from "@/lib/customer/session";
import { dayLong, localDay, money } from "../format";

/** Every purchase of the customer, in all stores. */
export default async function CustomerPurchasesPage() {
  const overview = (await loadCustomerOverview())!;
  return <>
    <h1 className="capp-title">Minhas compras</h1>
    {overview.purchases.length === 0 && <div className="capp-empty"><span>🛍️</span><strong>Nenhuma compra ainda</strong><small>Suas compras no crediário CredMaisPay aparecem aqui.</small></div>}
    <div className="capp-list">{overview.purchases.map((purchase) => {
      const paid = purchase.installments.filter((item) => item.status === "paid").length;
      const open = purchase.installments.filter((item) => item.status !== "paid" && item.status !== "cancelled" && !item.renegotiated);
      const lateCount = open.filter((item) => item.due_on < overview.today).length;
      const done = open.length === 0 && purchase.status !== "cancelled";
      return <Link key={purchase.sale_id} href={`/cliente/compras/${purchase.sale_id}`} className="capp-card capp-purchase">
        <div className="capp-purchase-head">
          <span className="capp-row-icon"><ShoppingBag size={18} /></span>
          <div><strong>{purchase.product}</strong><small><Store size={12} className="inline" /> {purchase.store} · {dayLong(localDay(purchase.created_at))}</small></div>
          <ChevronRight size={18} className="capp-chevron" />
        </div>
        <div className="capp-progress"><span style={{ width: `${Math.round(paid / Math.max(1, purchase.installment_count) * 100)}%` }} /></div>
        <div className="capp-split"><span>{paid} de {purchase.installment_count} pagas</span>
          {purchase.status === "cancelled" ? <span className="capp-pill">Cancelada</span> : done ? <span className="capp-pill is-good">Quitada</span>
            : <strong className={lateCount ? "capp-text-bad" : undefined}>{money(open.reduce((sum, item) => sum + Number(item.updated_cents ?? item.amount_cents), 0))} em aberto</strong>}</div>
        {lateCount > 0 && <span className="capp-pill is-bad">{lateCount} em atraso</span>}
        {done && <span className="capp-seal">🏅 Compra quitada · bom pagador</span>}
      </Link>;
    })}</div>
  </>;
}
