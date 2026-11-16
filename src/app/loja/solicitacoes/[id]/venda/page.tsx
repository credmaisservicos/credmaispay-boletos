import Link from "next/link";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, CheckCircle2, Clock3, FileSignature, MessageCircle, Printer, QrCode, ReceiptText, WalletCards } from "lucide-react";
import { completeSale } from "@/app/actions/applications";
import { createSaleEntryPix } from "@/app/actions/ux-wave";
import { AutoRefresh } from "@/components/auto-refresh";
import { EntryPaymentOptions } from "@/components/billing/entry-payment-options";
import { portalLinkCookieName, portalLinkTokenHash } from "@/lib/billing/portal-link";
import { DueDateInput } from "@/components/store/due-date-input";
import { SaleLinksPanel } from "@/components/store/sale-links-panel";
import { CarnetPreview } from "@/components/billing/carnet-preview";
import { Suspense } from "react";
import { frequencyLabel } from "@/lib/billing/payment-terms";
import { requireStoreCan } from "@/lib/store/context";
import { storeCan } from "@/lib/store/permissions";
import { addDays } from "@/lib/ui/dates";
import { formatCents, formatDateTime, formatDay, todayInBrazil } from "@/lib/ui/labels";

const ENTRY_ERRORS: Record<string, string> = {
  "entrada-not_configured": "A integração com o Asaas ainda não está configurada no servidor.",
  "entrada-store_document": "Complete o CNPJ ou CPF da loja no cadastro para gerar o Pix pago pela loja.",
  "entrada-unsupported_frequency": "Pix Automático vale só para vendas mensais ou semanais.",
  "entrada-failed": "O Asaas não gerou o Pix da entrada. Tente novamente em instantes.",
  "entrada-not_needed": "Esta venda não tem entrada pendente.",
};
const deliveryLabel = (status?: string) => ({ accepted: "aceito pelo provedor", failed: "não enviado", unknown: "sem confirmação", skipped: "sem contato cadastrado" }[status ?? ""] ?? "não informado");

/**
 * Sale in one screen: confirm the approved sale, then show the entry Pix QR code and the QR code of the
 * customer link (contract acceptance on the customer's phone) side by side, with live status of both.
 */
export default async function SaleScreenPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ erro?: string; venda?: string; aviso?: string; link?: string; whatsapp?: string; email?: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { client, storeName, membership } = await requireStoreCan("vender");
  const canSensitive = storeCan(membership, "vendas_sensiveis");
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
  const [{ data: customer }, { data: contract }, { data: holidays }, { data: firstInstallment }] = await Promise.all([
    client.from("customers").select("full_name, phone, email").eq("id", application.customer_id).maybeSingle(),
    sale ? client.from("sale_contracts").select("status, accepted_at, accepted_name").eq("sale_id", sale.id).maybeSingle() : Promise.resolve({ data: null }),
    client.from("holidays").select("day, name").gte("day", today).lte("day", addDays(today, 120)),
    sale ? client.from("installments").select("due_on").eq("sale_id", sale.id).order("installment_number").limit(1).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  if (!customer) notFound();
  const { data: automatic } = sale
    ? await client.from("pix_automatic_authorizations").select("status, copy_paste, expires_at").eq("sale_id", sale.id).order("created_at", { ascending: false }).limit(1).maybeSingle()
    : { data: null };
  const portalCookie = await cookies();
  const portalToken = portalCookie.get(portalLinkCookieName(id))?.value;
  const { data: activePortalLink } = sale
    ? await client.from("customer_portal_links").select("token_hash").eq("sale_id", sale.id).is("revoked_at", null).gt("expires_at", new Date().toISOString()).order("created_at", { ascending: false }).limit(1).maybeSingle()
    : { data: null };
  const tokenHash = portalLinkTokenHash(portalToken);
  const portalBase = (process.env.STORE_HOST ? `https://${process.env.STORE_HOST}` : process.env.APP_URL ?? "").replace(/\/+$/, "");
  const initialPortalUrl = sale && portalToken && tokenHash === activePortalLink?.token_hash ? `${portalBase}/c/${portalToken}` : undefined;

  const entryNeeded = Boolean(sale && sale.entry_cents > 0 && sale.entry_status !== "not_required");
  const entryPaid = sale?.entry_status === "paid";
  const accepted = contract?.status === "accepted";
  const waiting = Boolean(sale && sale.status === "active" && ((entryNeeded && !entryPaid && sale.entry_status !== "cancelled") || (contract && contract.status === "pending")));
  const customerPhone = customer.phone.replace(/\D/g, "");
  const dueDate = application.proposed_first_due_on >= today ? application.proposed_first_due_on : today;

  const entryDone = !entryNeeded || entryPaid;
  const steps = [
    { label: "Confirmar a venda", done: Boolean(sale) },
    { label: sale?.entry_charge_method === "store_pix" && sale.entry_status !== "cancelled" ? "Repassar entrada à CredMaisPay" : "Receber a entrada", done: Boolean(sale) && entryDone },
    { label: "Aceite do contrato", done: accepted },
    { label: "Carnê disponível ao cliente", done: Boolean(sale && accepted && sale.status === "active") },
  ];
  const currentStep = steps.findIndex((step) => !step.done);
  return <div className="page-content ob-page lv-page">
    {waiting && <AutoRefresh seconds={5} />}
    <div className="ob-hello om-rise">
      <div><p>Venda em uma tela · {application.protocol}</p><h1>{customer.full_name}</h1></div>
      <div className="ob-acts"><Link href={`/loja/solicitacoes/${id}`} className="ob-btn"><ArrowLeft size={16} aria-hidden /> Ficha da solicitação</Link></div>
    </div>
    <ol className="lv-stepcards" aria-label="Etapas da venda">{steps.map((step, index) => <li key={step.label} className={step.done ? "is-done" : index === currentStep ? "is-current" : ""} aria-current={index === currentStep ? "step" : undefined}><span aria-hidden="true">{step.done ? <CheckCircle2 size={16} /> : index + 1}</span><strong>{step.label}</strong><small>{step.done ? "Feito" : index === currentStep ? "Agora" : "Depois"}</small></li>)}</ol>
    <div className="lv-split">
    <div className="lv-stack">
    <p className="ob-quiet">{!sale ? "Confirme a venda com o cliente na loja." : sale.status === "cancelled" ? "Venda cancelada. O carnê não deve ser entregue." : accepted ? "Contrato aceito. O carnê está disponível no app do cliente; imprima ou envie o resumo, se necessário." : contract?.status === "pending" ? "Mostre o QR do contrato ao cliente. O status atualiza sozinho." : "O contrato ainda não está disponível; esta tela atualiza sozinha."}{waiting && <span className="om-live" aria-hidden="true" />}</p>
    {query.venda && sale && <div className="info-banner" role="status">
      Venda concluída. {accepted ? "Contrato aceito. O carnê está disponível no app do cliente." : <>O cliente já pode ler e aceitar o contrato no celular.
        {query.aviso === "incerto" ? " O envio ficou sem confirmação; confira a seção Contrato abaixo e gere outro link se necessário."
          : query.link === "failed" ? " Não foi possível criar o link do contrato. Gere o QR abaixo ou avise a CredMaisPay."
          : query.link === "unknown" ? " Não foi possível confirmar a criação do link. Confira a seção Contrato abaixo."
          : query.link === "created" || query.whatsapp || query.email ? ` Link criado. WhatsApp: ${deliveryLabel(query.whatsapp)}; e-mail: ${deliveryLabel(query.email)}. “Aceito” significa que o provedor recebeu o pedido, não confirma entrega no aparelho.` : ""}</>}
    </div>}
    {query.erro && ENTRY_ERRORS[query.erro] && <div className="form-error" role="alert">{ENTRY_ERRORS[query.erro]}</div>}

    {!sale && decision && !canSensitive && <section className="ob-card"><h2>Confirmar a venda</h2><p className="status-explainer">Seu acesso não permite concluir a venda. Peça ao responsável da loja ou a quem tem essa permissão.</p></section>}
    {!sale && decision && canSensitive && <section className="ob-card ob-dark">
      <h2>Confirmar a venda</h2>
      <p>Aprovação válida até {formatDay(decision.valid_until)}. {decision.approved_installment_count} × até {formatCents(decision.approved_installment_cents)} · {frequencyLabel(decision.approved_payment_frequency ?? "monthly")} · entrada {formatCents(decision.approved_entry_cents)} · total parcelado {formatCents(decision.approved_total_installments_cents)}.</p>
      <form action={completeSale} className="sale-completion">
        <input type="hidden" name="application_id" value={application.id} />
        <div className="form-field"><label htmlFor="first_due_on">Vencimento da primeira parcela</label><DueDateInput id="first_due_on" name="first_due_on" defaultValue={dueDate} min={today} max={addDays(today, 90)} holidays={holidays ?? []} /><small className="form-microcopy">Entre hoje e os próximos 90 dias.</small></div>
        <button className="button-primary" type="submit"><WalletCards size={16} aria-hidden /> Confirmar venda</button>
      </form>
    </section>}

    {sale && <>
      <div className="sale-status-row" aria-live="polite">
        {entryNeeded && <span className={`status-pill ${entryPaid ? "status-approved" : "status-pending"}`}>{entryPaid ? <CheckCircle2 size={12} /> : <Clock3 size={12} />} {sale.entry_charge_method === "store_pix" && sale.entry_status === "pending" ? "Repasse da loja pendente" : `Entrada ${entryPaid ? "paga" : sale.entry_status === "cancelled" ? "cancelada" : "pendente"}`}</span>}
        <span className={`status-pill ${accepted ? "status-approved" : "status-pending"}`}>{accepted ? <CheckCircle2 size={12} /> : <Clock3 size={12} />} Contrato {accepted ? "aceito" : contract ? (contract.status === "cancelled" ? "cancelado" : "aguardando aceite") : "não gerado"}</span>
        {sale.status === "cancelled" && <span className="status-pill status-declined">Venda cancelada</span>}
      </div>
      {sale.status === "cancelled" && <section className="ob-card"><h2>Venda cancelada</h2><p className="status-explainer">Esta venda foi cancelada. Veja os detalhes na ficha da solicitação.</p></section>}
      {sale.status === "active" && !contract && <section className="ob-card"><h2><FileSignature size={18} className="mr-1 inline" aria-hidden />Contrato</h2><p className="status-explainer">A CredMaisPay ainda não gerou o contrato desta venda. Esta tela atualiza sozinha quando ele estiver disponível.</p></section>}
      {sale.status === "active" && contract?.status === "cancelled" && <section className="ob-card"><h2><FileSignature size={18} className="mr-1 inline" aria-hidden />Contrato</h2><p className="status-explainer">Contrato cancelado. Fale com a CredMaisPay para regularizar.</p></section>}
      {sale.status === "active" && contract?.status === "pending" && <section className="ob-card ob-dark lv-sale-hero" aria-labelledby="await-accept">
        <div className="ob-head"><h2 id="await-accept">Aguardando aceite do cliente</h2><span className="om-live" aria-hidden="true" /></div>
        <p>O cliente aponta a câmera para o QR, lê e aceita o contrato no celular dele. Esta tela atualiza sozinha assim que ele aceitar.</p>
        <SaleLinksPanel saleId={sale.id} hasPhone={customer.phone.replace(/\D/g, "").length >= 10} hasEmail={Boolean(customer.email?.trim())} initialUrl={initialPortalUrl} hasActiveLink={Boolean(activePortalLink)} />
        <p className="ob-quiet">Prefere fazer no seu aparelho? Abra o <Link className="table-link" href={`/loja/solicitacoes/${id}#aceite`}>aceite no balcão</Link>, depois de confirmar o código do cliente.</p>
      </section>}
      {accepted && sale.status === "active" && <section className="ob-card ob-dark lv-sale-hero" aria-labelledby="accepted-title">
        <div className="ob-head"><h2 id="accepted-title"><svg className="lv-check-anim" viewBox="0 0 24 24" width="28" height="28" aria-hidden="true"><circle className="om-draw" pathLength={1000} cx="12" cy="12" r="10" fill="none" stroke="currentColor" strokeWidth="2" /><path className="om-draw lv-check-tick" pathLength={1000} d="M7.5 12.5l3 3 6-6.5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /></svg>Contrato aceito</h2></div>
        <p>Aceito em {formatDateTime(contract!.accepted_at!)} por <strong>{contract!.accepted_name}</strong>.</p>
        {entryNeeded && !entryPaid && sale.entry_status !== "cancelled"
          ? <div className="lv-next"><h3>{sale.entry_charge_method === "store_pix" ? "Próximo passo: repassar a entrada à CredMaisPay" : `Próximo passo: cobrar a entrada de ${formatCents(sale.entry_cents)}`}</h3>
            {canSensitive ? <EntryPaymentOptions sale={sale} applicationId={application.id} action={createSaleEntryPix} automatic={automatic} automaticAvailable={sale.payment_frequency === "monthly" || sale.payment_frequency === "weekly"} /> : <p className="status-explainer">Seu acesso não permite cobrar a entrada. Fale com o responsável da loja.</p>}</div>
          : <div className="lv-next"><h3>Carnê disponível para o cliente</h3>
            {entryNeeded && entryPaid && <p className="sale-complete-note"><CheckCircle2 size={16} /> Entrada recebida{sale.entry_paid_at ? ` em ${formatDateTime(sale.entry_paid_at)}` : ""}.</p>}
            <p>{automatic?.status === "active" ? "As parcelas são debitadas por Pix Automático. O carnê impresso serve de comprovante dos vencimentos." : "Os boletos de todas as parcelas são emitidos em até 1 minuto e aparecem no app do cliente. Imprima o carnê ou mande o resumo."}</p>
            <div className="lv-quick"><Link className="ob-white-btn" href={`/crediario/carnes/${sale.id}`}><Printer size={16} aria-hidden /> Abrir carnê para imprimir</Link><Link className="ob-btn" href={`/loja/solicitacoes/${id}/resumo`}><ReceiptText size={16} aria-hidden /> Resumo e recibo</Link>{customerPhone.length >= 10 && <a className="ob-btn" href={`https://wa.me/55${customerPhone}?text=${encodeURIComponent(`Obrigado pela compra na ${storeName}, ${customer.full_name.split(/\s+/)[0]}! ${sale.installment_count}x de ${formatCents(sale.installment_cents)} (${frequencyLabel(sale.payment_frequency).toLowerCase()}), primeiro vencimento em ${formatDay(firstInstallment?.due_on ?? application.proposed_first_due_on)}. Os boletos ficam no seu app do cliente.`)}`} target="_blank" rel="noreferrer"><MessageCircle size={16} aria-hidden /> Enviar no WhatsApp</a>}</div></div>}
      </section>}
      {sale.status === "active" && !accepted && entryNeeded && <section className="ob-card">
        <h2><QrCode size={18} className="mr-1 inline" aria-hidden />Entrada · {formatCents(sale.entry_cents)}</h2>
        {entryPaid ? <p className="sale-complete-note"><CheckCircle2 size={16} /> Entrada recebida{sale.entry_paid_at ? ` em ${formatDateTime(sale.entry_paid_at)}` : ""}.</p>
          : sale.entry_status === "cancelled" ? <p className="status-explainer">Entrada cancelada junto com a venda.</p>
          : canSensitive ? <EntryPaymentOptions sale={sale} applicationId={application.id} action={createSaleEntryPix} automatic={automatic} automaticAvailable={sale.payment_frequency === "monthly" || sale.payment_frequency === "weekly"} /> : <p className="status-explainer">Seu acesso não permite cobrar a entrada. Fale com o responsável da loja.</p>}
      </section>}
      <p className="status-explainer">{sale.installment_count} × {formatCents(sale.installment_cents)} · {frequencyLabel(sale.payment_frequency)}. Código do cliente, aceite no balcão e entrega continuam na <Link className="table-link" href={`/loja/solicitacoes/${id}`}>ficha da solicitação</Link>.</p>
    </>}
    </div>
    <aside className="lv-sticky lv-stack" aria-label="Resumo da venda">
      <section className="ob-card ob-dark">
        <div className="ob-head"><h2>Resumo da venda</h2><span className="ob-label">{steps.filter((step) => step.done).length} de {steps.length}</span></div>
        <dl className="lv-facts lv-facts-col">
          <div><dt>Cliente</dt><dd>{customer.full_name}</dd></div>
          {sale ? <>
            <div><dt>Parcelas</dt><dd>{sale.installment_count} × {formatCents(sale.installment_cents)}</dd></div>
            <div><dt>Frequência</dt><dd>{frequencyLabel(sale.payment_frequency)}</dd></div>
            <div><dt>Entrada</dt><dd>{sale.entry_cents > 0 ? `${formatCents(sale.entry_cents)} · ${entryPaid ? "paga" : sale.entry_status === "cancelled" ? "cancelada" : sale.entry_charge_method === "store_pix" ? "recebida na loja; repasse pendente" : "pendente"}` : "Sem entrada"}</dd></div>
            <div><dt>Contrato</dt><dd>{accepted ? "Aceito" : contract ? (contract.status === "cancelled" ? "Cancelado" : "Aguardando aceite") : "Não gerado"}</dd></div>
          </> : decision ? <>
            <div><dt>Aprovado</dt><dd>{decision.approved_installment_count} × até {formatCents(decision.approved_installment_cents)}</dd></div>
            <div><dt>Entrada</dt><dd>{decision.approved_entry_cents > 0 ? formatCents(decision.approved_entry_cents) : "Sem entrada"}</dd></div>
            <div><dt>Total parcelado</dt><dd>{formatCents(decision.approved_total_installments_cents)}</dd></div>
            <div><dt>Válida até</dt><dd>{formatDay(decision.valid_until)}</dd></div>
          </> : null}
        </dl>
        <p>{currentStep === -1 ? "Venda concluída." : `Agora: ${steps[currentStep].label.toLowerCase()}.`}</p>
      </section>
      <section className="ob-card">
        <h2>Na hora da venda</h2>
        <ul className="lv-need">
          <li><CheckCircle2 size={15} aria-hidden /> Confira o documento com foto do cliente</li>
          <li><CheckCircle2 size={15} aria-hidden /> O cliente aceita o contrato pelo QR ou no balcão</li>
          <li><CheckCircle2 size={15} aria-hidden /> Entregue o carnê só depois do aceite</li>
        </ul>
        <div className="lv-side-links"><Link className="ob-chip" href="/loja/tutorial/concluir-venda" target="_blank" rel="noreferrer">Guia: concluir a venda</Link><Link className="ob-chip" href="/loja/tutorial/aceite-do-contrato" target="_blank" rel="noreferrer">Guia: aceite</Link></div>
      </section>
      {/* After the acceptance the next step is the carnet: a picture of its first page before printing. */}
      {sale && accepted && sale.status === "active" && <Suspense fallback={null}><CarnetPreview client={client} saleId={sale.id} /></Suspense>}
    </aside>
    </div>
  </div>;
}
