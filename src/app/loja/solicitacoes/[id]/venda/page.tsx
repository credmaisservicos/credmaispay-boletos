import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, CheckCircle2, Clock3, FileSignature, Printer, QrCode, WalletCards } from "lucide-react";
import { completeSale } from "@/app/actions/applications";
import { createSaleEntryPix } from "@/app/actions/ux-wave";
import { AutoRefresh } from "@/components/auto-refresh";
import { EntryPaymentOptions } from "@/components/billing/entry-payment-options";
import { DueDateInput } from "@/components/store/due-date-input";
import { SaleLinksPanel } from "@/components/store/sale-links-panel";
import { frequencyLabel } from "@/lib/billing/payment-terms";
import { requireStoreCan } from "@/lib/store/context";
import { addDays } from "@/lib/ui/dates";
import { formatCents, formatDateTime, formatDay, todayInBrazil } from "@/lib/ui/labels";

const ENTRY_ERRORS: Record<string, string> = {
  "entrada-not_configured": "A integração com o Asaas ainda não está configurada no servidor.",
  "entrada-store_document": "Complete o CNPJ ou CPF da loja no cadastro para gerar o Pix pago pela loja.",
  "entrada-unsupported_frequency": "Pix Automático vale só para vendas mensais ou semanais.",
  "entrada-failed": "O Asaas não gerou o Pix da entrada. Tente novamente em instantes.",
  "entrada-not_needed": "Esta venda não tem entrada pendente.",
};

/**
 * Sale in one screen: confirm the approved sale, then show the entry Pix QR code and the QR code of the
 * customer link (contract acceptance on the customer's phone) side by side, with live status of both.
 */
export default async function SaleScreenPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ erro?: string; venda?: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { client } = await requireStoreCan("vender");
  const query = await searchParams;
  const [{ data: application }, { data: decision }, { data: sale }] = await Promise.all([
    client.from("applications").select("id, protocol, status, customer_id, proposed_first_due_on").eq("id", id).maybeSingle(),
    client.from("application_decisions").select("action, approved_sale_amount_cents, approved_entry_cents, approved_installment_count, approved_installment_cents, approved_payment_frequency, approved_total_installments_cents, valid_until")
      .eq("application_id", id).order("created_at", { ascending: false }).limit(1).maybeSingle(),
    client.from("sales").select("id, status, entry_cents, entry_status, entry_charge_id, entry_pix_copy_paste, entry_charge_expires_at, entry_charge_method, entry_paid_at, installment_count, installment_cents, payment_frequency")
      .eq("application_id", id).maybeSingle(),
  ]);
  if (!application) notFound();
  const today = todayInBrazil();
  const approvalValid = application.status === "approved" && decision?.action === "approved" && decision.valid_until >= today;
  if (!sale && !approvalValid) redirect(`/loja/solicitacoes/${id}`);
  const [{ data: customer }, { data: contract }, { data: holidays }] = await Promise.all([
    client.from("customers").select("full_name, phone").eq("id", application.customer_id).maybeSingle(),
    sale ? client.from("sale_contracts").select("status, accepted_at, accepted_name").eq("sale_id", sale.id).maybeSingle() : Promise.resolve({ data: null }),
    client.from("holidays").select("day, name").gte("day", today).lte("day", addDays(today, 120)),
  ]);
  if (!customer) notFound();
  const { data: automatic } = sale
    ? await client.from("pix_automatic_authorizations").select("status, copy_paste, expires_at").eq("sale_id", sale.id).order("created_at", { ascending: false }).limit(1).maybeSingle()
    : { data: null };

  const entryNeeded = Boolean(sale && sale.entry_cents > 0 && sale.entry_status !== "not_required");
  const entryPaid = sale?.entry_status === "paid";
  const accepted = contract?.status === "accepted";
  const waiting = Boolean(sale && sale.status === "active" && ((entryNeeded && !entryPaid && sale.entry_status !== "cancelled") || (contract && contract.status === "pending")));
  const dueDate = application.proposed_first_due_on >= today ? application.proposed_first_due_on : today;

  return <div className="page-content">
    {waiting && <AutoRefresh seconds={5} />}
    <div className="page-heading">
      <div><p className="eyebrow">Venda em uma tela · {application.protocol}</p><h1>{customer.full_name}</h1>
        <p>{sale ? "Mostre os QR codes ao cliente. O status atualiza sozinho." : "Confirme a venda com o cliente na loja."}</p></div>
      <Link href={`/loja/solicitacoes/${id}`} className="button-secondary"><ArrowLeft size={14} /> Ficha da solicitação</Link>
    </div>
    {query.venda && sale && <div className="info-banner" role="status">Venda concluída. Agora o cliente paga a entrada e aceita o contrato no celular.</div>}
    {query.erro && ENTRY_ERRORS[query.erro] && <div className="form-error" role="alert">{ENTRY_ERRORS[query.erro]}</div>}

    {!sale && decision && <section className="detail-card action-card">
      <h2>Confirmar a venda</h2>
      <p>Aprovação válida até {formatDay(decision.valid_until)}. {decision.approved_installment_count} × até {formatCents(decision.approved_installment_cents)} · {frequencyLabel(decision.approved_payment_frequency ?? "monthly")} · entrada {formatCents(decision.approved_entry_cents)} · total parcelado {formatCents(decision.approved_total_installments_cents)}.</p>
      <form action={completeSale} className="sale-completion">
        <input type="hidden" name="application_id" value={application.id} />
        <div className="form-field"><label htmlFor="first_due_on">Vencimento da primeira parcela</label><DueDateInput id="first_due_on" name="first_due_on" defaultValue={dueDate} min={today} max={addDays(today, 90)} holidays={holidays ?? []} /><small className="form-microcopy">Entre hoje e os próximos 90 dias.</small></div>
        <button className="button-primary" type="submit"><WalletCards size={14} /> Confirmar venda</button>
      </form>
    </section>}

    {sale && <>
      <div className="sale-status-row" aria-live="polite">
        {entryNeeded && <span className={`status-pill ${entryPaid ? "status-approved" : "status-pending"}`}>{entryPaid ? <CheckCircle2 size={12} /> : <Clock3 size={12} />} Entrada {entryPaid ? "paga" : sale.entry_status === "cancelled" ? "cancelada" : "pendente"}</span>}
        <span className={`status-pill ${accepted ? "status-approved" : "status-pending"}`}>{accepted ? <CheckCircle2 size={12} /> : <Clock3 size={12} />} Contrato {accepted ? "aceito" : contract ? (contract.status === "cancelled" ? "cancelado" : "aguardando aceite") : "não gerado"}</span>
        {sale.status === "cancelled" && <span className="status-pill status-declined">Venda cancelada</span>}
      </div>
      <div className="sale-screen-grid">
        <section className="detail-card">
          <h2><QrCode size={15} className="mr-1 inline" />Entrada{entryNeeded ? ` · ${formatCents(sale.entry_cents)}` : ""}</h2>
          {!entryNeeded ? <p className="status-explainer">Venda sem entrada.</p>
            : entryPaid ? <p className="sale-complete-note"><CheckCircle2 size={16} /> Entrada recebida{sale.entry_paid_at ? ` em ${formatDateTime(sale.entry_paid_at)}` : ""}.</p>
            : sale.entry_status === "cancelled" ? <p className="status-explainer">Entrada cancelada junto com a venda.</p>
            : <EntryPaymentOptions sale={sale} applicationId={application.id} action={createSaleEntryPix} automatic={automatic} automaticAvailable={sale.payment_frequency === "monthly" || sale.payment_frequency === "weekly"} />}
        </section>
        <section className="detail-card">
          <h2><FileSignature size={15} className="mr-1 inline" />Contrato</h2>
          {accepted ? <p className="sale-complete-note"><CheckCircle2 size={16} /> Aceito em {formatDateTime(contract!.accepted_at!)} por <strong>{contract!.accepted_name}</strong>.</p>
            : !contract ? <p className="status-explainer">A CredMaisPay ainda não gerou o contrato desta venda.</p>
            : contract.status === "cancelled" ? <p className="status-explainer">Contrato cancelado junto com a venda.</p>
            : sale.status === "active" && <SaleLinksPanel saleId={sale.id} hasPhone={customer.phone.replace(/\D/g, "").length >= 10} />}
        </section>
      </div>
      {accepted && sale.status === "active" && (!entryNeeded || entryPaid) && <section className="detail-card">
        <h2><Printer size={15} className="mr-1 inline" />Carnê</h2>
        <p className="status-explainer">{automatic?.status === "active" ? "As parcelas são debitadas por Pix Automático. O carnê impresso serve de comprovante dos vencimentos." : "Os boletos de todas as parcelas são emitidos em até 1 minuto e aparecem no app do cliente. Imprima o carnê para entregar ao cliente."}</p>
        <Link className="button-primary" href={`/crediario/carnes/${sale.id}`}><Printer size={14} /> Abrir carnê para imprimir</Link>
      </section>}
      <p className="status-explainer">{sale.installment_count} × {formatCents(sale.installment_cents)} · {frequencyLabel(sale.payment_frequency)}. Código do cliente, aceite no balcão e entrega continuam na <Link className="table-link" href={`/loja/solicitacoes/${id}`}>ficha da solicitação</Link>.</p>
    </>}
  </div>;
}
