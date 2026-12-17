import { CredComprasIdentity } from "@/components/credcompras-identity";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { MessageCircle, Printer } from "lucide-react";
import { Suspense } from "react";
import { PrintCarnetButton } from "@/components/billing/print-carnet-button";
import { CarnetPreview } from "@/components/billing/carnet-preview";
import { SaleProgress, type SaleProgressStep } from "@/components/store/sale-progress";
import { StoreCrumb } from "@/components/store/store-crumb";
import { ErrorNote } from "@/components/ui";
import { DataTable } from "@/components/ui/data-table";
import { frequencyLabel } from "@/lib/billing/payment-terms";
import { applicationListQuery, applicationReturnParam } from "@/lib/store/application-list-return";
import { requireStoreCan } from "@/lib/store/context";
import { storeCan } from "@/lib/store/permissions";
import { formatCents, formatCpf, formatDateTime, formatDay } from "@/lib/ui/labels";

const percentage = (basisPoints: number) => `${(basisPoints / 100).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%`;

/** Printable sale summary for the customer, with the entry receipt when it was paid. */
export default async function SaleSummaryPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ origem?: string; voltar?: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { client, storeName, membership, storeId } = await requireStoreCan("propostas_ler");
  const query = await searchParams;
  const returnParam = applicationReturnParam(applicationListQuery(query.voltar));
  const detailHref = `/loja/solicitacoes/${id}${returnParam ? `?${returnParam}` : ""}`;
  const fromSale = query.origem === "venda" && storeCan(membership, "vendas_concluir");
  const parentHref = fromSale ? `/loja/solicitacoes/${id}/venda${returnParam ? `?${returnParam}` : ""}` : detailHref;
  const parentLabel = fromSale ? "Venda" : "Ficha da solicitação";
  const { data: application } = await client.from("applications").select("id, protocol, customer_id, sale_description").eq("id", id).maybeSingle();
  if (!application) notFound();
  const [{ data: customer }, { data: sale, error: saleError }] = await Promise.all([
    client.from("customers").select("full_name, cpf, phone").eq("id", application.customer_id).maybeSingle(),
    client.from("sales").select("id, created_at, cash_price_cents, sale_amount_cents, entry_cents, entry_status, entry_paid_at, installment_count, installment_cents, total_installments_cents, payment_frequency, status, addon_rate_bps, commission_cents, commission_rate_bps, payout_model").eq("application_id", id).eq("store_id", storeId).maybeSingle(),
  ]);
  if (saleError) return <div className="chronicle-page request-flow lv-page">
    <header className="chronicle-page-header request-heading"><div><StoreCrumb parent={parentLabel} href={parentHref}>Resumo</StoreCrumb><h1>Resumo da compra</h1></div></header>
    <ErrorNote retry>Não foi possível consultar a venda para gerar o resumo. Tente novamente.</ErrorNote>
  </div>;
  // Not sold yet: the summary only exists after the sale, so go back to the request.
  if (!sale) redirect(detailHref);
  if (!customer) notFound();
  const [{ data: installments, error: installmentsError }, { data: acceptedContract, error: contractError }] = await Promise.all([
    client.from("installments").select("installment_number, due_on, amount_cents, status").eq("sale_id", sale.id).order("installment_number"),
    client.from("sale_contracts").select("accepted_at").eq("store_id", storeId).eq("sale_id", sale.id).eq("status", "accepted").maybeSingle(),
  ]);
  const canReviewCommission = sale.payout_model === "advance" && storeCan(membership, "repasses_ler");

  const paid = (installments ?? []).filter((item) => item.status === "paid").length;
  const nextDue = (installments ?? []).find((item) => item.status !== "paid" && item.status !== "cancelled");
  const entryLabel = sale.entry_status === "paid" ? "paga" : sale.entry_status === "cancelled" ? "cancelada" : "pendente";
  const hasReceipt = sale.entry_cents > 0 && sale.entry_status === "paid";
  const entryDone = sale.entry_cents === 0 || hasReceipt;
  const steps: SaleProgressStep[] = [
    { label: "Venda confirmada", status: sale.status === "cancelled" ? "cancelled" : "done" },
    { label: sale.entry_cents > 0 ? "Entrada recebida" : "Sem entrada", status: entryDone ? "done" : sale.entry_status === "cancelled" ? "cancelled" : "pending" },
    { label: "Resumo pronto para consultar", status: installmentsError ? "unavailable" : "done" },
  ];
  const phone = customer.phone.replace(/\D/g, "");
  const share = sale.status !== "cancelled" && phone.length >= 10 ? `https://wa.me/55${phone}?text=${encodeURIComponent(`Resumo da sua compra na ${storeName} (protocolo ${application.protocol}): ${sale.installment_count}x de ${formatCents(sale.installment_cents)}${sale.entry_cents > 0 ? `, entrada de ${formatCents(sale.entry_cents)}` : ""}, total parcelado ${formatCents(sale.total_installments_cents)}. Após aceitar o contrato, confira os vencimentos e os meios de pagamento disponíveis no app da CredCompras.`)}` : null;

  return <div className="chronicle-page request-flow lv-page">
    <header className="chronicle-page-header request-heading task-workspace no-print"><div><StoreCrumb parent={parentLabel} href={parentHref}>Resumo</StoreCrumb><h1>{hasReceipt ? "Resumo e recibo" : "Resumo da compra"}</h1></div>
      <div className="ob-acts">{!installmentsError && <PrintCarnetButton label="Imprimir ou salvar em PDF" />}{share && <a className="chronicle-button" href={share} target="_blank" rel="noreferrer"><MessageCircle size={16} aria-hidden /> Enviar no WhatsApp</a>}</div></header>
    <div className="task-workspace">
      <div className="task-split request-summary-grid lv-print-block">
      <article className="sale-summary w-full min-w-0 break-words max-sm:!p-4 print:!p-0">
        <header className="flex-wrap"><CredComprasIdentity size="lg" /><div><strong>Resumo da compra no crediário</strong><small>{storeName} · protocolo {application.protocol} · {formatDateTime(sale.created_at)}</small></div></header>
        <dl className="sale-summary-grid">
          <div><dt>Cliente</dt><dd>{customer.full_name}</dd></div>
          <div><dt>CPF</dt><dd>{formatCpf(customer.cpf)}</dd></div>
          <div><dt>Produto</dt><dd>{application.sale_description || "—"}</dd></div>
          {sale.cash_price_cents != null && <>
            <div><dt>Preço à vista</dt><dd>{formatCents(sale.cash_price_cents)}</dd></div>
            <div><dt>Comissão incluída</dt><dd>{formatCents(sale.sale_amount_cents - sale.cash_price_cents)}</dd></div>
          </>}
          <div><dt>{sale.cash_price_cents != null ? "Preço no crediário antes dos juros" : "Valor da compra"}</dt><dd>{formatCents(sale.sale_amount_cents)}</dd></div>
          <div><dt>Entrada</dt><dd>{sale.entry_cents > 0 ? `${formatCents(sale.entry_cents)} · ${entryLabel}` : "Sem entrada"}</dd></div>
          <div><dt>Parcelamento</dt><dd>{sale.installment_count}x de {formatCents(sale.installment_cents)} · {frequencyLabel(sale.payment_frequency).toLowerCase()}</dd></div>
          <div><dt>Total parcelado</dt><dd>{formatCents(sale.total_installments_cents)}</dd></div>
          <div><dt>Situação</dt><dd>{sale.status === "active" ? "Ativa" : sale.status === "cancelled" ? "Cancelada" : "Encerrada"}</dd></div>
        </dl>
        {installmentsError ? <ErrorNote retry>Não foi possível carregar as parcelas. Tente novamente antes de entregar o resumo.</ErrorNote> : installments?.length ? <DataTable caption="Parcelas no resumo da compra" className="sale-summary-table max-sm:[&_td]:!px-1 max-sm:[&_th]:!px-1"><thead><tr><th scope="col">Parcela</th><th scope="col">Vencimento</th><th scope="col">Valor</th><th scope="col">Situação</th></tr></thead>
          <tbody>{installments.map((item) => <tr key={item.installment_number}><td>{item.installment_number}/{sale.installment_count}</td><td>{formatDay(item.due_on)}</td><td>{formatCents(item.amount_cents)}</td><td>{item.status === "paid" ? "Paga" : item.status === "cancelled" ? "Cancelada" : "A pagar"}</td></tr>)}</tbody></DataTable>
          : <p className="sale-summary-note">Nenhuma parcela registrada para esta venda.</p>}
        <p className="sale-summary-note">{sale.status === "cancelled" ? "Venda cancelada. Este resumo fica disponível para consulta." : "Após o aceite do contrato, acompanhe as parcelas no app do cliente. Lá você também vê o contrato, paga adiantado e fala com o atendimento. Pague somente pelos boletos da CredCompras."}</p>
        {hasReceipt && <section className="sale-receipt">
          <strong>Recibo da entrada</strong>
          <p>Recebemos de {customer.full_name}, CPF {formatCpf(customer.cpf)}, o valor de {formatCents(sale.entry_cents)} referente à entrada da compra protocolo {application.protocol}{sale.entry_paid_at ? `, pago em ${formatDateTime(sale.entry_paid_at)}` : ""}.</p>
          <div className="sale-signatures"><span>{storeName}</span><span>Cliente</span></div>
        </section>}
      </article>
      <aside className="lv-sticky lv-stack no-print" aria-label="Resumo rápido">
        <section className="chronicle-widget request-card" aria-labelledby="sale-pricing-title">
          <h2 id="sale-pricing-title">Histórico das condições da venda</h2>
          <ol className="request-history-list">
            <li><strong>{formatDateTime(sale.created_at)} · Venda registrada</strong><p>Acréscimo do parcelamento registrado na venda: {percentage(sale.addon_rate_bps)}.</p>
              {canReviewCommission && <p>Comissão registrada na venda: {percentage(sale.commission_rate_bps)} · {formatCents(sale.commission_cents)}.</p>}</li>
            {acceptedContract?.accepted_at && <li><strong>{formatDateTime(acceptedContract.accepted_at)} · Contrato aceito</strong></li>}
          </ol>
          {contractError && <ErrorNote retry>Não foi possível consultar a data do aceite.</ErrorNote>}
        </section>
        {!installmentsError && Boolean(installments?.length) && <section className="chronicle-widget request-card">
          <h2>Situação das parcelas</h2>
          <dl className="request-facts request-facts-column">
            <div><dt>Parcelas pagas</dt><dd>{paid} de {sale.installment_count}</dd></div>
            <div><dt>Próximo vencimento</dt><dd>{nextDue ? `${formatDay(nextDue.due_on)} · ${formatCents(nextDue.amount_cents)}` : "Nenhum em aberto"}</dd></div>
          </dl>
          <progress className="request-progress" aria-label="Parcelas pagas" value={paid} max={Math.max(1, sale.installment_count)} />
        </section>}
        <section className="chronicle-widget request-card">
          <h2>{sale.status === "cancelled" ? "Carnê da venda" : "Para entregar ao cliente"}</h2>
          <p className="ob-quiet">{sale.status === "cancelled" ? "Disponível para consulta do histórico da venda." : "Entregue o carnê ao cliente após o aceite do contrato."}</p>
          <div className="lv-side-links"><Link className="chronicle-button" href={`/crediario/carnes/${sale.id}`}><Printer size={16} aria-hidden /> Abrir carnê</Link><Link className="ob-chip" href="/loja/tutorial/resumo-e-carne" target="_blank" rel="noreferrer">Guia: resumo e carnê</Link></div>
        </section>
        {sale.status === "active" && <div className="hidden has-[.carnet-preview-card]:block [&_.carnet-preview-card>a]:hidden">
          <Suspense fallback={null}><CarnetPreview client={client} saleId={sale.id} /></Suspense>
        </div>}
        <details className="chronicle-widget request-card"><summary className="disclosure-button">Andamento da venda</summary><SaleProgress steps={steps} /></details>
      </aside>
      </div>
    </div>
  </div>;
}
