import Link from "next/link";
import { AlertTriangle, CalendarClock, ChevronRight, FileSignature, Wallet } from "lucide-react";
import { loadCustomerOverview, openItems } from "@/lib/customer/session";
import { CopyButton } from "@/components/copy-button";
import { dayLong, money } from "../format";

/** Customer home: what to pay next, what is late, pending contracts and the purchases. */
export default async function CustomerHomePage() {
  const overview = (await loadCustomerOverview())!;
  const items = openItems(overview);
  const late = items.filter((item) => item.late);
  const next = items.find((item) => !item.late);
  const openTotal = items.reduce((sum, item) => sum + item.amount_cents, 0);
  const pendingContracts = overview.purchases.filter((purchase) => purchase.contract?.status === "pending");
  const firstName = overview.name?.split(" ")[0] ?? "cliente";
  const highlight = late[0] ?? next;

  return <>
    <h1 className="capp-title">Olá, {firstName}</h1>
    <section className="capp-hero">
      <span>Total em aberto</span>
      <strong>{money(openTotal)}</strong>
      <small>{items.length} parcela(s) · {overview.purchases.filter((purchase) => purchase.status !== "cancelled").length} compra(s)</small>
    </section>

    {late.length > 0 && <Link href={`/cliente/compras/${late[0].purchase.sale_id}`} className="capp-alert"><AlertTriangle size={18} /><span><strong>{late.length} parcela(s) em atraso</strong><small>Pague para evitar novos encargos ou peça um acordo no Atendimento.</small></span><ChevronRight size={18} /></Link>}
    {pendingContracts.map((purchase) => <Link key={purchase.sale_id} href={`/cliente/compras/${purchase.sale_id}#contrato`} className="capp-alert is-info"><FileSignature size={18} /><span><strong>Contrato aguardando seu aceite</strong><small>{purchase.product} · {purchase.store}</small></span><ChevronRight size={18} /></Link>)}

    {highlight && <section className="capp-card">
      <div className="capp-card-head"><CalendarClock size={18} /><h2>{highlight.late ? "Pague primeiro" : "Próximo vencimento"}</h2></div>
      <p className="capp-big">{money(highlight.amount_cents)}</p>
      <p className="capp-muted">{highlight.label} · {highlight.purchase.product} · vence {dayLong(highlight.due_on)}{highlight.late ? " (atualizado com multa e juros)" : ""}</p>
      {highlight.digitable_line && <div className="capp-copy"><code>{highlight.digitable_line}</code><CopyButton value={highlight.digitable_line} label="Copiar linha digitável" /></div>}
      {highlight.boleto_url ? <a className="capp-button" href={highlight.boleto_url} target="_blank" rel="noreferrer">Abrir boleto</a> : <p className="capp-muted">Boleto em emissão pela CredMaisPay. Assim que sair, aparece aqui.</p>}
    </section>}

    {items.length > 1 && <section className="capp-section">
      <div className="capp-section-head"><h2>Todas as parcelas em aberto</h2></div>
      <p className="capp-muted">Você pode pagar qualquer parcela a qualquer momento, inclusive adiantado.</p>
      {items.map((item) => <article key={`${item.purchase.sale_id}-${item.label}`} className={`capp-installment ${item.late ? "is-late" : ""}`}>
        <div className="capp-installment-head"><strong>{item.label}</strong><span className={`capp-pill ${item.late ? "is-bad" : "is-info"}`}>{item.late ? "Em atraso" : "A vencer"}</span></div>
        <p className="capp-split"><span>{item.purchase.product} · vence {dayLong(item.due_on)}</span><strong>{money(item.amount_cents)}</strong></p>
        {item.digitable_line && <div className="capp-copy"><code>{item.digitable_line}</code><CopyButton value={item.digitable_line} label="Copiar" /></div>}
        {item.boleto_url ? <a className="capp-button is-secondary" href={item.boleto_url} target="_blank" rel="noreferrer">Abrir boleto</a> : <p className="capp-muted">Boleto em emissão pela CredMaisPay.</p>}
      </article>)}
    </section>}

    <section className="capp-section">
      <div className="capp-section-head"><h2>Minhas compras</h2><Link href="/cliente/compras">Ver todas</Link></div>
      {overview.purchases.length === 0 && <p className="capp-muted">Nenhuma compra no crediário ainda.</p>}
      {overview.purchases.slice(0, 4).map((purchase) => {
        const paid = purchase.installments.filter((item) => item.status === "paid").length;
        const lateCount = purchase.installments.filter((item) => item.status !== "paid" && item.status !== "cancelled" && !item.renegotiated && item.due_on < overview.today).length;
        return <Link key={purchase.sale_id} href={`/cliente/compras/${purchase.sale_id}`} className="capp-row">
          <span className="capp-row-icon"><Wallet size={18} /></span>
          <span className="capp-row-main"><strong>{purchase.product}</strong><small>{purchase.store} · {paid}/{purchase.installment_count} pagas</small></span>
          <span className={`capp-pill ${purchase.status === "cancelled" ? "" : lateCount ? "is-bad" : paid === purchase.installment_count ? "is-good" : "is-info"}`}>{purchase.status === "cancelled" ? "Cancelada" : lateCount ? "Em atraso" : paid === purchase.installment_count ? "Quitada" : "Em dia"}</span>
        </Link>;
      })}
    </section>
  </>;
}
