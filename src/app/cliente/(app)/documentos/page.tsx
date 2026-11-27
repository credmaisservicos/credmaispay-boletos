import { CalendarPlus, FileCheck2, Receipt } from "lucide-react";
import { requireCustomerOverview, purchaseOutstandingCents, purchaseReceiptDate } from "@/lib/customer/session";
import { dayLong, localDay } from "../format";
import { DocSearch, type DocGroup } from "./doc-search";
import { BackToAccount } from "../back-to-account";
import { CustomerRecordsNav } from "../customer-records-nav";

/** All of the customer's documents: contracts, receipts, payoff statements, yearly statement, calendar. */
export default async function CustomerDocumentsPage() {
  const overview = await requireCustomerOverview();
  const years = [...new Set(overview.purchases.flatMap((purchase) => [...purchase.installments, ...(purchase.agreement?.installments ?? [])].filter((item) => item.status === "paid" && item.paid_at).map((item) => localDay(item.paid_at!).slice(0, 4))))].sort().reverse();
  const nothingDue = overview.purchases.some((purchase) => purchase.status !== "cancelled") && overview.purchases.every((purchase) => purchaseOutstandingCents(purchase) === 0);
  const groups: DocGroup[] = overview.purchases.map((purchase) => {
    const paid = purchase.installments.filter((item) => item.status === "paid");
    const done = purchase.status !== "cancelled" && purchaseOutstandingCents(purchase) === 0 && purchase.installments.every((item) => item.status === "paid" || item.status === "cancelled" || item.renegotiated) && !(purchase.agreement?.installments ?? []).some((item) => item.status === "open");
    return {
      id: purchase.sale_id, title: purchase.product, meta: `${purchase.store} · protocolo ${purchase.protocol} · ${dayLong(localDay(purchase.created_at))}`,
      docs: [
        ...(purchase.contract?.status === "pending" && purchase.status !== "cancelled" ? [{ href: `/cliente/compras/${purchase.sale_id}#contrato`, label: "Ler e aceitar contrato", kind: "contract" as const }] : []),
        ...(purchase.contract ? [{ href: `/api/cliente/contrato/${purchase.sale_id}`, label: purchase.contract.status === "accepted" ? `Contrato aceito em PDF${purchase.contract.accepted_at ? ` · ${dayLong(localDay(purchase.contract.accepted_at))}` : ""}` : purchase.contract.status === "pending" ? "Contrato para aceite em PDF" : "Contrato em PDF", kind: "contract" as const }] : []),
        ...(purchaseReceiptDate(purchase) ? [{ href: `/api/cliente/documento?tipo=compra&compra=${purchase.sale_id}`, label: "Comprovante da compra em PDF", kind: "receipt" as const }] : []),
        ...(purchase.entry_status === "paid" && purchase.entry_cents > 0 ? [{ href: `/api/cliente/documento?tipo=recibo&compra=${purchase.sale_id}&entrada=1`, label: `Recibo da entrada${purchase.entry_paid_at ? ` · ${dayLong(localDay(purchase.entry_paid_at))}` : ""}`, kind: "receipt" as const }] : []),
        ...paid.map((item) => ({ href: `/api/cliente/documento?tipo=recibo&compra=${purchase.sale_id}&parcela=${item.number}`, label: `Recibo da parcela ${item.number}${item.paid_at ? ` · ${dayLong(localDay(item.paid_at))}` : ""}`, kind: "receipt" as const })),
        ...(purchase.agreement?.installments ?? []).filter((item) => item.status === "paid").map((item) => ({ href: `/api/cliente/documento?tipo=recibo&compra=${purchase.sale_id}&acordo=${item.number}`, label: `${item.is_entry ? "Recibo da entrada do acordo" : `Recibo da parcela ${item.number} do acordo`}${item.paid_at ? ` · ${dayLong(localDay(item.paid_at))}` : ""}`, kind: "receipt" as const })),
        ...(done ? [{ href: `/api/cliente/documento?tipo=quitacao&compra=${purchase.sale_id}`, label: "Declaração de quitação", kind: "payoff" as const }] : []),
    ],
    };
  });
  return <>
    <BackToAccount /><div className="capp-page-heading"><h1 className="capp-title">Meus documentos</h1><p>Escolha o tipo de documento ou busque pelo produto, pela loja ou pelo protocolo.</p></div>
    <CustomerRecordsNav current="documentos" />
    <DocSearch groups={groups} />
    <div className="capp-finance-split">
    <section className="capp-card">
      <div className="capp-card-head"><Receipt size={18} aria-hidden /><h2>Extrato anual</h2></div>
      <p className="capp-muted">Parcelas da compra e do acordo com pagamento registrado no ano.</p>
      {years.length ? <div className="capp-chips">{years.map((year) => <a key={year} className="capp-chip" href={`/api/cliente/documento?tipo=extrato&ano=${year}`} aria-label={`Baixar extrato anual de ${year}`}>{year}</a>)}</div> : <p className="capp-muted">Nenhuma parcela paga com data registrada.</p>}
    </section>
    {nothingDue && <section className="capp-card">
      <div className="capp-card-head"><FileCheck2 size={18} aria-hidden /><h2>Declaração de nada consta</h2></div>
      <p className="capp-muted">Todas as suas compras estão quitadas. Baixe a declaração de que não há valores em aberto no crediário.</p>
      <a className="capp-button is-secondary" href="/api/cliente/documento?tipo=nada-consta">Baixar declaração</a>
    </section>}
    </div>
    <details className="capp-card capp-fold"><summary><CalendarPlus size={18} aria-hidden /> Adicionar vencimentos à agenda</summary><div className="capp-fold-body">
      <p className="capp-muted">Baixe e abra no celular para adicionar todos os vencimentos à sua agenda, com lembrete na véspera.</p>
      <a className="capp-button is-secondary" href="/api/cliente/calendario">Adicionar à agenda</a>
    </div></details>
  </>;
}
