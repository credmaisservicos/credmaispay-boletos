import { CalendarPlus, FileCheck2, FileText, Receipt } from "lucide-react";
import { loadCustomerOverview } from "@/lib/customer/session";
import { dayLong, localDay } from "../format";

/** All of the customer's documents: contracts, receipts, payoff statements, yearly statement, calendar. */
export default async function CustomerDocumentsPage() {
  const overview = (await loadCustomerOverview())!;
  const years = [...new Set(overview.purchases.flatMap((purchase) => purchase.installments.filter((item) => item.paid_at).map((item) => item.paid_at!.slice(0, 4))))].sort().reverse();
  return <>
    <h1 className="capp-title">Meus documentos</h1>
    <section className="capp-card">
      <div className="capp-card-head"><CalendarPlus size={18} /><h2>Vencimentos na agenda</h2></div>
      <p className="capp-muted">Baixe e abra no celular para adicionar todos os vencimentos à sua agenda, com lembrete na véspera.</p>
      <a className="capp-button is-secondary" href="/api/cliente/calendario">Adicionar à agenda</a>
    </section>
    <section className="capp-card">
      <div className="capp-card-head"><Receipt size={18} /><h2>Extrato anual</h2></div>
      <p className="capp-muted">Todos os pagamentos do ano, para seu controle e o imposto de renda.</p>
      {years.length ? <div className="capp-chips">{years.map((year) => <a key={year} className="capp-chip" href={`/api/cliente/documento?tipo=extrato&ano=${year}`}>{year}</a>)}</div> : <p className="capp-muted">Nenhum pagamento registrado ainda.</p>}
    </section>
    {overview.purchases.map((purchase) => {
      const paid = purchase.installments.filter((item) => item.status === "paid");
      const done = purchase.status !== "cancelled" && purchase.installments.every((item) => item.status === "paid" || item.status === "cancelled" || item.renegotiated) && !(purchase.agreement?.installments ?? []).some((item) => item.status === "open");
      return <section key={purchase.sale_id} className="capp-card">
        <div className="capp-card-head"><FileText size={18} /><h2>{purchase.product}</h2></div>
        <p className="capp-muted">{purchase.store} · protocolo {purchase.protocol} · {dayLong(localDay(purchase.created_at))}</p>
        <div className="capp-doc-list">
          {purchase.contract && <a href={`/api/cliente/contrato/${purchase.sale_id}`}><FileText size={16} /> Contrato (PDF)</a>}
          {done && <a href={`/api/cliente/documento?tipo=quitacao&compra=${purchase.sale_id}`}><FileCheck2 size={16} /> Declaração de quitação</a>}
          {paid.map((item) => <a key={item.number} href={`/api/cliente/documento?tipo=recibo&compra=${purchase.sale_id}&parcela=${item.number}`}><Receipt size={16} /> Recibo da parcela {item.number}</a>)}
        </div>
        {!paid.length && !purchase.contract && <p className="capp-muted">Os documentos aparecem aqui conforme você paga.</p>}
      </section>;
    })}
  </>;
}
