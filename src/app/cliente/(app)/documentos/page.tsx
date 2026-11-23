import { CalendarPlus, FileCheck2, Receipt } from "lucide-react";
import { requireCustomerOverview, purchaseOutstandingCents } from "@/lib/customer/session";
import { dayLong, localDay } from "../format";
import { DocSearch, type DocGroup } from "./doc-search";
import { BackToAccount } from "../back-to-account";

/** All of the customer's documents: contracts, receipts, payoff statements, yearly statement, calendar. */
export default async function CustomerDocumentsPage() {
  const overview = await requireCustomerOverview();
  const years = [...new Set(overview.purchases.flatMap((purchase) => [...purchase.installments, ...(purchase.agreement?.installments ?? [])].filter((item) => item.paid_at).map((item) => item.paid_at!.slice(0, 4))))].sort().reverse();
  const nothingDue = overview.purchases.some((purchase) => purchase.status !== "cancelled") && overview.purchases.every((purchase) => purchaseOutstandingCents(purchase) === 0);
  const groups: DocGroup[] = overview.purchases.map((purchase) => {
    const paid = purchase.installments.filter((item) => item.status === "paid");
    const done = purchase.status !== "cancelled" && purchase.installments.every((item) => item.status === "paid" || item.status === "cancelled" || item.renegotiated) && !(purchase.agreement?.installments ?? []).some((item) => item.status === "open");
    return {
      id: purchase.sale_id, title: purchase.product, meta: `${purchase.store} · protocolo ${purchase.protocol} · ${dayLong(localDay(purchase.created_at))}`,
      docs: [
        ...(purchase.contract?.status === "pending" && purchase.status !== "cancelled" ? [{ href: `/cliente/compras/${purchase.sale_id}#contrato`, label: "Ler e aceitar contrato", kind: "contract" as const }] : []),
        ...(purchase.contract ? [{ href: `/api/cliente/contrato/${purchase.sale_id}`, label: "Baixar contrato em PDF", kind: "contract" as const }] : []),
        ...(done ? [{ href: `/api/cliente/documento?tipo=quitacao&compra=${purchase.sale_id}`, label: "Declaração de quitação", kind: "payoff" as const }] : []),
        ...(purchase.entry_status === "paid" && purchase.entry_cents > 0 ? [{ href: `/api/cliente/documento?tipo=recibo&compra=${purchase.sale_id}&entrada=1`, label: "Recibo da entrada", kind: "receipt" as const }] : []),
        ...paid.map((item) => ({ href: `/api/cliente/documento?tipo=recibo&compra=${purchase.sale_id}&parcela=${item.number}`, label: `Recibo da parcela ${item.number}`, kind: "receipt" as const })),
        ...(purchase.agreement?.installments ?? []).filter((item) => item.status === "paid").map((item) => ({ href: `/api/cliente/documento?tipo=recibo&compra=${purchase.sale_id}&acordo=${item.number}`, label: item.is_entry ? "Recibo da entrada do acordo" : `Recibo da parcela ${item.number} do acordo`, kind: "receipt" as const })),
      ],
    };
  });
  return <>
    <BackToAccount /><div className="capp-page-heading"><h1 className="capp-title">Meus documentos</h1><p>Contratos, recibos, quitação e extratos em um só lugar.</p></div>
    <DocSearch groups={groups} />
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
    {nothingDue && <section className="capp-card">
      <div className="capp-card-head"><FileCheck2 size={18} /><h2>Declaração de nada consta</h2></div>
      <p className="capp-muted">Todas as suas compras estão quitadas. Baixe a declaração de que não há valores em aberto no crediário.</p>
      <a className="capp-button is-secondary" href="/api/cliente/documento?tipo=nada-consta">Baixar declaração</a>
    </section>}
  </>;
}
