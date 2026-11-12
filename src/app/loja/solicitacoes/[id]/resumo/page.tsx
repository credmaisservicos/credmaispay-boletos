import Image from "next/image";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, CheckCircle2, MessageCircle, Printer } from "lucide-react";
import { Suspense } from "react";
import { PrintCarnetButton } from "@/components/billing/print-carnet-button";
import { CarnetPreview } from "@/components/billing/carnet-preview";
import { frequencyLabel } from "@/lib/billing/payment-terms";
import { requireStore } from "@/lib/store/context";
import { formatCents, formatCpf, formatDateTime, formatDay } from "@/lib/ui/labels";

/** Printable sale summary for the customer, with the entry receipt when it was paid. */
export default async function SaleSummaryPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { client, storeName } = await requireStore();
  const { data: application } = await client.from("applications").select("id, protocol, customer_id, sale_description").eq("id", id).maybeSingle();
  if (!application) notFound();
  const [{ data: customer }, { data: sale }] = await Promise.all([
    client.from("customers").select("full_name, cpf, phone").eq("id", application.customer_id).maybeSingle(),
    client.from("sales").select("id, created_at, sale_amount_cents, entry_cents, entry_status, entry_paid_at, installment_count, installment_cents, total_installments_cents, payment_frequency, status").eq("application_id", id).maybeSingle(),
  ]);
  // Not sold yet: the summary only exists after the sale, so go back to the request.
  if (!sale) redirect(`/loja/solicitacoes/${id}`);
  if (!customer) notFound();
  const { data: installments } = await client.from("installments").select("installment_number, due_on, amount_cents, status").eq("sale_id", sale.id).order("installment_number");

  const paid = (installments ?? []).filter((item) => item.status === "paid").length;
  const nextDue = (installments ?? []).find((item) => item.status !== "paid" && item.status !== "cancelled");
  const entryDone = sale.entry_cents === 0 || sale.entry_status === "paid";
  const steps = [
    { label: "Venda confirmada", done: true },
    { label: sale.entry_cents > 0 ? "Entrada recebida" : "Sem entrada", done: entryDone },
    { label: "Resumo entregue ao cliente", done: false },
  ];
  const currentStep = steps.findIndex((step) => !step.done);
  const phone = customer.phone.replace(/\D/g, "");
  const share = phone.length >= 10 ? `https://wa.me/55${phone}?text=${encodeURIComponent(`Resumo da sua compra na ${storeName} (protocolo ${application.protocol}): ${sale.installment_count}x de ${formatCents(sale.installment_cents)}${sale.entry_cents > 0 ? `, entrada de ${formatCents(sale.entry_cents)}` : ""}, total parcelado ${formatCents(sale.total_installments_cents)}. Os boletos ficam no app do cliente. Pague somente pelos boletos da CredMaisPay.`)}` : null;

  return <div className="page-content ob-page lv-page">
    <div className="ob-hello om-rise no-print"><div><p>Venda {application.protocol}</p><h1>Resumo e recibo</h1></div>
      <div className="ob-acts"><Link className="ob-btn" href={`/loja/solicitacoes/${id}`}><ArrowLeft size={16} aria-hidden /> Voltar</Link>{share && <a className="ob-btn" href={share} target="_blank" rel="noreferrer"><MessageCircle size={16} aria-hidden /> Enviar no WhatsApp</a>}<PrintCarnetButton label="Imprimir ou salvar em PDF" /></div></div>
    <ol className="lv-stepcards no-print" aria-label="Etapas da venda">{steps.map((step, index) => <li key={step.label} className={step.done ? "is-done" : index === currentStep ? "is-current" : ""} aria-current={index === currentStep ? "step" : undefined}><span aria-hidden="true">{step.done ? <CheckCircle2 size={16} /> : index + 1}</span><strong>{step.label}</strong><small>{step.done ? "Feito" : index === currentStep ? "Agora" : "Depois"}</small></li>)}</ol>
    <div className="lv-split lv-print-block">
    <article className="sale-summary">
      <header><Image src="/brand/credmaispay.png" alt="CredMaisPay" width={2170} height={725} className="sale-summary-logo" /><div><strong>Resumo da compra no crediário</strong><small>{storeName} · protocolo {application.protocol} · {formatDateTime(sale.created_at)}</small></div></header>
      <dl className="sale-summary-grid">
        <div><dt>Cliente</dt><dd>{customer.full_name}</dd></div>
        <div><dt>CPF</dt><dd>{formatCpf(customer.cpf)}</dd></div>
        <div><dt>Produto</dt><dd>{application.sale_description || "—"}</dd></div>
        <div><dt>Valor da compra</dt><dd>{formatCents(sale.sale_amount_cents)}</dd></div>
        <div><dt>Entrada</dt><dd>{sale.entry_cents > 0 ? `${formatCents(sale.entry_cents)}${sale.entry_status === "paid" ? " · paga" : " · pendente"}` : "Sem entrada"}</dd></div>
        <div><dt>Parcelamento</dt><dd>{sale.installment_count}x de {formatCents(sale.installment_cents)} · {frequencyLabel(sale.payment_frequency).toLowerCase()}</dd></div>
        <div><dt>Total parcelado</dt><dd>{formatCents(sale.total_installments_cents)}</dd></div>
        <div><dt>Situação</dt><dd>{sale.status === "active" ? "Ativa" : sale.status === "cancelled" ? "Cancelada" : "Encerrada"}</dd></div>
      </dl>
      <table className="sale-summary-table"><thead><tr><th>Parcela</th><th>Vencimento</th><th>Valor</th><th>Situação</th></tr></thead>
        <tbody>{(installments ?? []).map((item) => <tr key={item.installment_number}><td>{item.installment_number}/{sale.installment_count}</td><td>{formatDay(item.due_on)}</td><td>{formatCents(item.amount_cents)}</td><td>{item.status === "paid" ? "Paga" : item.status === "cancelled" ? "Cancelada" : "A pagar"}</td></tr>)}</tbody></table>
      <p className="sale-summary-note">Os boletos são emitidos pela CredMaisPay e ficam no app do cliente (/cliente), onde também é possível pagar adiantado, ver o contrato e falar com o atendimento. Pague somente pelos boletos da CredMaisPay.</p>
      {sale.entry_cents > 0 && sale.entry_status === "paid" && <section className="sale-receipt">
        <strong>Recibo da entrada</strong>
        <p>Recebemos de {customer.full_name}, CPF {formatCpf(customer.cpf)}, o valor de {formatCents(sale.entry_cents)} referente à entrada da compra protocolo {application.protocol}{sale.entry_paid_at ? `, pago em ${formatDateTime(sale.entry_paid_at)}` : ""}.</p>
        <div className="sale-signatures"><span>{storeName}</span><span>Cliente</span></div>
      </section>}
    </article>
    <aside className="lv-sticky lv-stack no-print" aria-label="Resumo rápido">
      <section className="ob-card ob-dark">
        <h2>Resumo rápido</h2>
        <dl className="lv-facts lv-facts-col">
          <div><dt>Total parcelado</dt><dd>{formatCents(sale.total_installments_cents)}</dd></div>
          <div><dt>Parcelas pagas</dt><dd>{paid} de {sale.installment_count}</dd></div>
          <div><dt>Próximo vencimento</dt><dd>{nextDue ? `${formatDay(nextDue.due_on)} · ${formatCents(nextDue.amount_cents)}` : "Nenhum em aberto"}</dd></div>
        </dl>
        <span className="lv-meter" aria-hidden="true"><i style={{ width: `${sale.installment_count ? Math.round(paid / sale.installment_count * 100) : 0}%` }} /></span>
      </section>
      <section className="ob-card">
        <h2>Entregue ao cliente</h2>
        <ul className="lv-need">
          <li><CheckCircle2 size={15} aria-hidden /> Este resumo impresso ou em PDF</li>
          <li><CheckCircle2 size={15} aria-hidden /> O carnê com os vencimentos</li>
          <li><CheckCircle2 size={15} aria-hidden /> O aviso: pagar só pelos boletos da CredMaisPay</li>
        </ul>
        <div className="lv-side-links"><Link className="ob-chip" href={`/crediario/carnes/${sale.id}`}><Printer size={16} aria-hidden /> Abrir carnê</Link><Link className="ob-chip" href="/loja/tutorial/resumo-e-carne" target="_blank" rel="noreferrer">Guia: resumo e carnê</Link></div>
      </section>
      {sale.status === "active" && <Suspense fallback={null}><CarnetPreview client={client} saleId={sale.id} /></Suspense>}
    </aside>
    </div>
  </div>;
}
