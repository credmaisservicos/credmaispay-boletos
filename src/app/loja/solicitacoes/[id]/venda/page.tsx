import Link from "next/link";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { CheckCircle2, FileSignature, MessageCircle, Printer, QrCode, ReceiptText, WalletCards } from "lucide-react";
import { completeSale } from "@/app/actions/applications";
import { createSaleEntryPix } from "@/app/actions/ux-wave";
import { AutoRefresh } from "@/components/auto-refresh";
import { EntryPaymentOptions } from "@/components/billing/entry-payment-options";
import { entryIssueMessage } from "@/lib/billing/entry-payment";
import type { BuyerCompany } from "@/lib/billing/buyer-company";
import { portalLinkCookieName, portalLinkTokenHash } from "@/lib/billing/portal-link";
import { DueDateInput } from "@/components/store/due-date-input";
import { SaleLinksPanel } from "@/components/store/sale-links-panel";
import { SaleProgress, type SaleProgressStep } from "@/components/store/sale-progress";
import { SaleNextAction } from "@/components/store/next-step-card";
import { StoreCrumb } from "@/components/store/store-crumb";
import { PendingSubmit } from "@/components/pending-submit";
import { ErrorNote } from "@/components/ui";
import { formatInstallmentBreakdown, frequencyLabel } from "@/lib/billing/payment-terms";
import { isPreviewMode } from "@/lib/preview/client";
import { requireStoreCan } from "@/lib/store/context";
import { storeCan } from "@/lib/store/permissions";
import { applicationListHref, applicationListQuery, applicationReturnParam } from "@/lib/store/application-list-return";
import { storeSaleLinkGuidance, storeSaleStep } from "@/lib/workflow/store-sale";
import { addDays } from "@/lib/ui/dates";
import { formatCents, formatDateTime, formatDay, todayInBrazil } from "@/lib/ui/labels";
import { formatCnpj } from "@/lib/validation/cnpj";
import { hideEmail, hidePhone } from "@/lib/ui/masks";
import { usableCustomerEmail } from "@/lib/customer/email";

const ENTRY_ERRORS: Record<string, string> = {
  vencimento: "Confira o primeiro vencimento. Escolha uma data entre hoje e os próximos 90 dias.",
  "entrada-not_configured": "A integração com o Asaas ainda não está configurada no servidor.",
  "entrada-store_document": "Complete o CNPJ ou CPF da loja no cadastro para gerar o Pix de envio da entrada.",
  "entrada-unsupported_frequency": "Pix Automático vale só para vendas mensais ou semanais.",
  "entrada-unsupported_amounts": "As parcelas têm valores diferentes. Use o Pix comum para pagar a entrada.",
  "entrada-failed": "O Asaas não gerou o Pix da entrada. Tente novamente em instantes.",
  "entrada-uncertain": "O Asaas pode ter recebido o pedido, mas não confirmou o resultado. Não tente gerar outra cobrança; peça à CredCompras para conferir a autorização antes de continuar.",
  "entrada-not_needed": "Esta venda não tem entrada pendente.",
};
/**
 * Sale in one screen: confirm the approved sale, then show the entry Pix QR code and the QR code of the
 * customer link (contract acceptance on the customer's phone) side by side, with live status of both.
 */
export default async function SaleScreenPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ erro?: string; venda?: string; voltar?: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { client, storeId, storeName, membership } = await requireStoreCan("propostas_ler");
  const canSensitive = storeCan(membership, "vendas_concluir");
  const canReadContract = storeCan(membership, "documentos_ler");
  const canAccept = canReadContract && storeCan(membership, "propostas_aceite");
  const canEditDelivery = storeCan(membership, "pos_venda_ler") && storeCan(membership, "pos_venda_editar");
  const query = await searchParams;
  const listQuery = applicationListQuery(query.voltar);
  const contextParam = applicationReturnParam(listQuery);
  const detailPath = `/loja/solicitacoes/${id}`;
  const detailHref = contextParam ? `${detailPath}?${contextParam}` : detailPath;
  const saleHref = `${detailPath}/venda${contextParam ? `?${contextParam}` : ""}`;
  const summaryHref = `${detailPath}/resumo?origem=venda${contextParam ? `&${contextParam}` : ""}`;
  const [{ data: application }, { data: decision, error: decisionError }, { data: sale, error: saleError }] = await Promise.all([
    client.from("applications").select("id, protocol, status, customer_id, proposed_cash_price_cents, proposed_first_due_on, buyer_company").eq("id", id).maybeSingle(),
    client.from("application_decisions").select("action, approved_sale_amount_cents, approved_entry_cents, approved_installment_count, approved_installment_cents, approved_payment_frequency, approved_total_installments_cents, valid_until")
      .eq("application_id", id).order("created_at", { ascending: false }).limit(1).maybeSingle(),
    client.from("sales").select("id, status, entry_cents, entry_status, entry_charge_id, entry_pix_copy_paste, entry_charge_expires_at, entry_charge_method, entry_paid_at, entry_issue_status, installment_count, installment_cents, payment_frequency, payout_model")
      .eq("application_id", id).maybeSingle(),
  ]);
  if (!application) notFound();
  if (saleError || (!sale && decisionError)) return <div className="chronicle-page request-flow lv-page">
    <header className="chronicle-page-header request-heading"><div><StoreCrumb parent="Ficha da solicitação" href={detailHref}>Venda</StoreCrumb><h1>Venda indisponível</h1></div></header>
    <ErrorNote retry>Não foi possível carregar a venda ou a aprovação. Tente novamente antes de continuar.</ErrorNote>
  </div>;
  const today = todayInBrazil();
  const lastDue = addDays(today, 90);
  const proposedDue = application.proposed_first_due_on;
  const reuseDue = proposedDue >= today && proposedDue <= lastDue;
  const approvalValid = application.status === "approved" && decision?.action === "approved" && decision.valid_until >= today;
  if (!sale && !approvalValid) redirect(detailHref);
  const payoutCheck = !sale && canSensitive && !(await isPreviewMode())
    ? client.rpc("store_payout_verification_required") : Promise.resolve({ data: false, error: null });
  const [{ data: customer }, { data: contract, error: contractError }, { data: holidays }, { data: firstInstallment, error: firstInstallmentError }, { data: delivery, error: deliveryError }] = await Promise.all([
    client.from("customers").select("full_name, phone, email").eq("id", application.customer_id).maybeSingle(),
    sale && canReadContract ? client.from("sale_contracts").select("status, accepted_at, accepted_name").eq("sale_id", sale.id).maybeSingle() : Promise.resolve({ data: null, error: null }),
    !sale && !reuseDue ? client.from("holidays").select("day, name").gte("day", today).lte("day", lastDue) : Promise.resolve({ data: null }),
    sale ? client.from("installments").select("due_on, status, boleto_url, digitable_line").eq("sale_id", sale.id).order("installment_number").limit(1).maybeSingle() : Promise.resolve({ data: null, error: null }),
    sale ? client.from("sale_deliveries").select("delivered_on, scheduled_on").eq("sale_id", sale.id).maybeSingle() : Promise.resolve({ data: null, error: null }),
  ]);
  const payoutVerification = await payoutCheck;
  const payoutBlocked = !sale && canSensitive && (payoutVerification.error || payoutVerification.data !== false);
  if (!customer && !storeCan(membership, "clientes_ler")) return <div className="chronicle-page request-flow lv-page">
    <header className="chronicle-page-header request-heading"><div><StoreCrumb parent="Solicitações" href={applicationListHref(listQuery)}>Venda</StoreCrumb><h1>Venda {application.protocol}</h1></div></header>
    <p className="info-banner">Uma pessoa com acesso ao cadastro do cliente pode acompanhar esta venda.</p>
  </div>;
  if (!customer) notFound();
  const company = application.buyer_company as BuyerCompany | null;
  const canReadAdvance = sale?.status === "active" && sale.payout_model === "advance" && Boolean(delivery?.delivered_on) && storeCan(membership, "repasses_ler");
  const [{ data: automatic }, portalCookie, { data: activePortalLink, error: linkError }, { data: lastLinkAttempt, error: attemptError }, { data: advance, error: advanceError }, { data: payoutStore, error: payoutStoreError }] = await Promise.all([
    sale ? client.from("pix_automatic_authorizations").select("status, copy_paste, expires_at").eq("sale_id", sale.id).order("created_at", { ascending: false }).limit(1).maybeSingle() : { data: null },
    cookies(),
    sale && canAccept ? client.from("customer_portal_links").select("token_hash, expires_at").eq("sale_id", sale.id).is("revoked_at", null).gt("expires_at", new Date().toISOString()).order("created_at", { ascending: false }).limit(1).maybeSingle() : { data: null, error: null },
    sale && canAccept ? client.from("audit_events").select("created_at").eq("application_id", id).eq("event_type", "sale.links_sent").eq("details->>sale_id", sale.id).order("created_at", { ascending: false }).limit(1).maybeSingle() : { data: null, error: null },
    sale && canReadAdvance ? client.from("store_payouts").select("status").eq("store_id", storeId).eq("sale_id", sale.id).eq("source", "advance").order("created_at", { ascending: false }).order("id").limit(1).maybeSingle() : { data: null, error: null },
    canReadAdvance ? client.from("stores").select("payout_method").eq("id", storeId).maybeSingle() : { data: null, error: null },
  ]);
  const portalToken = canAccept ? portalCookie.get(portalLinkCookieName(id))?.value : undefined;
  const tokenHash = portalLinkTokenHash(portalToken);
  const portalBase = (process.env.STORE_HOST ? `https://${process.env.STORE_HOST}` : process.env.APP_URL ?? "").replace(/\/+$/, "");
  const initialPortalUrl = sale && portalToken && tokenHash === activePortalLink?.token_hash ? `${portalBase}/c/${portalToken}` : undefined;

  const entryNeeded = Boolean(sale && sale.entry_cents > 0 && sale.entry_status !== "not_required");
  const entryPaid = sale?.entry_status === "paid";
  const accepted = contract?.status === "accepted";
  const waiting = Boolean(sale && sale.status === "active" && ((entryNeeded && !entryPaid && sale.entry_status !== "cancelled") || contract?.status === "pending"));
  const customerPhone = customer.phone.replace(/\D/g, "");
  const customerEmail = usableCustomerEmail(customer.email);
  const firstBoletoReady = Boolean(firstInstallment?.boleto_url || firstInstallment?.digitable_line);
  const boletoPending = accepted && Boolean(firstInstallment && !["paid", "cancelled"].includes(firstInstallment.status) && !firstBoletoReady && automatic?.status !== "active");
  const entryIssue = sale && !sale.entry_pix_copy_paste && automatic?.status !== "active" ? entryIssueMessage(sale.entry_issue_status) : null;
  const nextSaleStep = storeSaleStep({
    detailHref, saleHref, approved: approvalValid, approvalUntil: decision?.valid_until, sale, contractStatus: contract?.status,
    contractUnavailable: Boolean(contractError), contractRestricted: !canReadContract, canAccept, canComplete: canSensitive, canEditDelivery,
    delivery, deliveryUnavailable: Boolean(deliveryError),
    advance: canReadAdvance ? { status: advance?.status, missingAccount: !payoutStore?.payout_method, unavailable: Boolean(advanceError || payoutStoreError) } : undefined,
  });

  const entryDone = !entryNeeded || entryPaid;
  const steps: SaleProgressStep[] = [
    { label: "Venda confirmada", status: sale?.status === "cancelled" ? "cancelled" : sale ? "done" : "pending" },
    { label: !entryNeeded ? "Sem entrada" : sale?.entry_charge_method === "store_pix" && sale.entry_status !== "cancelled" ? "Envio da entrada à CredCompras" : "Entrada recebida", status: !sale ? "unavailable" : entryDone ? "done" : sale.entry_status === "cancelled" ? "cancelled" : "pending" },
    { label: "Aceite do contrato", status: accepted ? "done" : contract?.status === "cancelled" ? "cancelled" : sale && canReadContract && !contractError ? "pending" : "unavailable" },
    { label: "Carnê disponível ao cliente", status: sale?.status !== "active" || !canReadContract || contractError || contract?.status === "cancelled" ? "unavailable" : accepted ? "done" : "pending" },
    { label: automatic?.status === "active" ? "Pix Automático ativo" : "Primeiro boleto emitido", status: sale?.status !== "active" || firstInstallmentError || !firstInstallment || firstInstallment.status === "cancelled" ? "unavailable" : automatic?.status === "active" || firstBoletoReady ? "done" : firstInstallment.status === "paid" ? "unavailable" : "pending" },
    { label: "Entrega registrada", status: sale?.status !== "active" || deliveryError ? "unavailable" : delivery?.delivered_on ? "done" : "pending" },
    ...(canReadAdvance ? [{ label: "Antecipação", status: advanceError ? "unavailable" : advance?.status === "completed" ? "done" : advance?.status === "cancelled" ? "cancelled" : "pending" } satisfies SaleProgressStep] : []),
  ];
  return <div className="chronicle-page request-flow lv-page">
    {(waiting || boletoPending) && <AutoRefresh seconds={waiting ? 5 : 20} />}
    <header className="chronicle-page-header request-heading">
      <div><StoreCrumb parent="Ficha da solicitação" href={detailHref}>Venda</StoreCrumb><h1 className="break-words">{company?.legal_name ?? customer.full_name}</h1>
        {company && <p>CNPJ {formatCnpj(company.cnpj)} · Representante {customer.full_name}</p>}<p>Protocolo {application.protocol}</p></div>
    </header>
    {query.venda && sale?.status === "active" && <div className="info-banner" role="status">
      Venda concluída. {accepted ? "Contrato aceito. O cliente já pode ver os vencimentos no app." : contract?.status === "pending" ? "Aguardando o aceite do cliente." : "Confira o status do contrato abaixo."}
    </div>}
    {query.erro && Object.hasOwn(ENTRY_ERRORS, query.erro) && <div className="form-error" role="alert">{ENTRY_ERRORS[query.erro]}</div>}
    {sale && <p className="screen-reader-only" role="status">{sale.status === "cancelled" ? "Venda cancelada." : !canReadContract ? "Contrato com acesso restrito." : contractError ? "Status do contrato indisponível." : accepted ? "Contrato aceito." : contract?.status === "pending" ? "Aguardando aceite do contrato." : contract?.status === "cancelled" ? "Contrato cancelado." : "Contrato ainda não gerado."}{entryNeeded && ` ${entryPaid ? "Entrada paga." : sale.entry_status === "cancelled" ? "Entrada cancelada." : sale.entry_charge_method === "store_pix" ? "Envio da entrada pendente." : "Entrada pendente."}`}</p>}
    {nextSaleStep && !payoutBlocked && <SaleNextAction step={sale?.status === "cancelled"
      ? { ...nextSaleStep, description: "Consulte a venda no histórico da solicitação. O carnê não deve ser entregue." }
      : nextSaleStep} />}
    <div className="request-overview request-sale-grid">
    <div className="lv-stack">

    {!sale && decision && !canSensitive && <section className="chronicle-widget request-card"><h2>Confirmar a venda</h2><p className="status-explainer">Seu acesso não permite concluir a venda. Peça ao responsável da loja ou a quem tem essa permissão.</p></section>}
    {payoutBlocked && <section className="chronicle-widget request-card" id="confirmar-venda">
      <h2>Confirmar a venda</h2>
      {payoutVerification.error || typeof payoutVerification.data !== "boolean" ? <ErrorNote retry>Não foi possível conferir a conta de recebimento. Atualize a página para continuar.</ErrorNote>
        : <p role="alert">A conta de recebimento precisa ser conferida antes de concluir a venda.
          {membership.role === "store_admin" ? <> Consulte o <Link className="table-link" href="/loja/perfil#credenciamento">status do credenciamento</Link> e fale com a CredCompras.</>
            : " Peça ao responsável da unidade para conferir o cadastro com a CredCompras."}</p>}
    </section>}
    {!sale && decision && canSensitive && !payoutBlocked && <section className="chronicle-widget request-card request-sale-stage" id="confirmar-venda" tabIndex={-1}>
      <h2>Confirmar a venda</h2>
      <p>Aprovação válida até {formatDay(decision.valid_until)}. Confira as condições com o cliente.</p>
      <dl className="request-facts">
        {application.proposed_cash_price_cents != null && <>
          <div><dt>Preço à vista</dt><dd>{formatCents(application.proposed_cash_price_cents)}</dd></div>
          <div><dt>Comissão incluída</dt><dd>{formatCents(decision.approved_sale_amount_cents - application.proposed_cash_price_cents)}</dd></div>
        </>}
        <div><dt>{application.proposed_cash_price_cents != null ? "Preço no crediário antes dos juros" : "Valor aprovado"}</dt><dd>{formatCents(decision.approved_sale_amount_cents)}</dd></div>
        <div><dt>Entrada</dt><dd>{decision.approved_entry_cents > 0 ? formatCents(decision.approved_entry_cents) : "Sem entrada"}</dd></div>
        <div><dt>Parcelamento</dt><dd>{formatInstallmentBreakdown(decision.approved_installment_count, decision.approved_total_installments_cents, formatCents)} · {frequencyLabel(decision.approved_payment_frequency ?? "monthly")}</dd></div>
        <div><dt>Total parcelado</dt><dd>{formatCents(decision.approved_total_installments_cents)}</dd></div>
        {reuseDue && <div><dt>Primeiro vencimento</dt><dd>{formatDay(proposedDue)}</dd></div>}
      </dl>
      <form action={completeSale} className="sale-completion">
        <input type="hidden" name="application_id" value={application.id} />
        <input type="hidden" name="voltar" value={listQuery} />
        {!reuseDue && <div className="form-field"><label htmlFor="first_due_on">Novo primeiro vencimento</label><DueDateInput id="first_due_on" name="first_due_on" defaultValue="" min={today} max={lastDue} holidays={holidays ?? []} /><small className="form-microcopy">A data da proposta ({formatDay(proposedDue)}) está fora do intervalo de hoje aos próximos 90 dias.</small></div>}
        <PendingSubmit className="button-primary" pendingLabel="Confirmando venda…"><WalletCards size={16} aria-hidden /> Confirmar venda</PendingSubmit>
      </form>
    </section>}

    {sale && <>
      {sale.status === "active" && contractError && <section className="chronicle-widget request-card" role="alert"><h2><FileSignature size={18} className="mr-1 inline" aria-hidden />Não foi possível consultar o contrato</h2><p className="status-explainer">Atualize esta página antes de orientar o cliente.</p><a className="table-link" href={saleHref}>Tentar novamente</a></section>}
      {sale.status === "active" && canReadContract && !contract && !contractError && <section className="chronicle-widget request-card"><h2><FileSignature size={18} className="mr-1 inline" aria-hidden />Contrato indisponível</h2><p className="status-explainer">Peça à CredCompras para conferir esta venda antes de enviar o link.</p><Link className="button-secondary" href={`/loja/suporte?solicitacao=${id}#novo`}>Pedir ajuda com o contrato</Link></section>}
      {sale.status === "active" && contract?.status === "cancelled" && <section className="chronicle-widget request-card"><h2><FileSignature size={18} className="mr-1 inline" aria-hidden />Contrato cancelado</h2><p className="status-explainer">Peça à CredCompras para conferir a situação da venda.</p><Link className="button-secondary" href={`/loja/suporte?solicitacao=${id}#novo`}>Pedir ajuda com o contrato</Link></section>}
      {sale.status === "active" && contract?.status === "pending" && <section className="chronicle-widget request-card request-sale-stage" id="contrato" tabIndex={-1} aria-labelledby="await-accept">
        <div className="chronicle-widget-header"><h2 id="await-accept">Link de aceite</h2><span className="om-live" aria-hidden="true" /></div>
        {canAccept ? <>
          <p>{storeSaleLinkGuidance({ active: Boolean(activePortalLink), attempted: Boolean(lastLinkAttempt), unavailable: Boolean(linkError || attemptError) })}</p>
          {(lastLinkAttempt || activePortalLink) && <p className="ob-quiet">
            {lastLinkAttempt && <>Última tentativa de envio: {formatDateTime(lastLinkAttempt.created_at)}. </>}
            {activePortalLink && <>Link ativo até {formatDateTime(activePortalLink.expires_at)}.</>}
          </p>}
          <p className="ob-quiet">Esta tela atualiza quando o cliente aceita o contrato.</p>
          <SaleLinksPanel saleId={sale.id} hasPhone={customerPhone.length >= 10} hasEmail={Boolean(customerEmail)}
            phoneHint={hidePhone(customer.phone)} emailHint={hideEmail(customerEmail ?? "")} initialUrl={initialPortalUrl} hasActiveLink={Boolean(activePortalLink)} />
          {storeCan(membership, "propostas_complementar") && <p className="ob-quiet">Para fazer no balcão, <Link className="table-link" href={`${detailHref}#verificacao`}>confirme o código do cliente</Link> e abra o <Link className="table-link" href={`${detailHref}#aceite`}>aceite no balcão</Link>.</p>}
        </> : <p className="status-explainer">Uma pessoa da loja com acesso ao aceite pode enviar o link para o cliente assinar.</p>}
      </section>}
      {accepted && sale.status === "active" && <section className="chronicle-widget request-card request-sale-stage" aria-labelledby="accepted-title">
        <div className="chronicle-widget-header"><h2 id="accepted-title"><CheckCircle2 size={18} aria-hidden />Contrato aceito</h2></div>
        <p>Aceito em {formatDateTime(contract!.accepted_at!)} por <strong>{contract!.accepted_name}</strong>.</p>
        {entryNeeded && !entryPaid && sale.entry_status !== "cancelled"
          ? <div className="request-sale-block" id="pagamento-entrada" tabIndex={-1}><h3>{sale.entry_charge_method === "store_pix" ? "Envio da entrada à CredCompras" : `Entrada de ${formatCents(sale.entry_cents)}`}</h3>
            {entryIssue && <p className="status-explainer" role="status">{entryIssue}</p>}
            {canSensitive ? <EntryPaymentOptions sale={sale} applicationId={application.id} action={createSaleEntryPix} returnQuery={listQuery} automatic={automatic} automaticAvailable={sale.payment_frequency === "monthly" || sale.payment_frequency === "weekly"} /> : <p className="status-explainer">Seu acesso não permite cobrar a entrada. Fale com o responsável da loja.</p>}</div>
          : <div className="request-sale-block" id="carne" tabIndex={-1}><h3>Carnê e resumo da compra</h3>
            {entryNeeded && entryPaid && <p className="sale-complete-note"><CheckCircle2 size={16} /> Entrada recebida{sale.entry_paid_at ? ` em ${formatDateTime(sale.entry_paid_at)}` : ""}.</p>}
            <p>{automatic?.status === "active" ? "As parcelas são debitadas por Pix Automático. O carnê impresso serve de comprovante dos vencimentos." : boletoPending ? "A primeira parcela aguarda emissão do boleto. O carnê e o resumo já mostram os vencimentos." : "O cliente pode acompanhar as parcelas pelo app. Imprima o carnê ou envie o resumo se precisar."}</p>
            <div className="chronicle-header-actions"><Link className="chronicle-button" data-primary href={`/crediario/carnes/${sale.id}`}><Printer size={16} className="shrink-0" aria-hidden /> Abrir carnê para imprimir</Link><Link className="chronicle-button" href={summaryHref}><ReceiptText size={16} aria-hidden /> {entryNeeded && entryPaid ? "Resumo e recibo" : "Resumo da compra"}</Link>{customerPhone.length >= 10 && <a className="chronicle-button" href={`https://wa.me/55${customerPhone}?text=${encodeURIComponent(`Obrigado pela compra na ${storeName}, ${customer.full_name.split(/\s+/)[0]}! ${sale.installment_count}x de ${formatCents(sale.installment_cents)} (${frequencyLabel(sale.payment_frequency).toLowerCase()}), primeiro vencimento em ${formatDay(firstInstallment?.due_on ?? application.proposed_first_due_on)}. Confira no app da CredCompras os vencimentos e os meios de pagamento disponíveis.`)}`} target="_blank" rel="noreferrer"><MessageCircle size={16} aria-hidden /> Enviar no WhatsApp</a>}</div></div>}
      </section>}
      {sale.status === "active" && !accepted && entryNeeded && <section className="chronicle-widget request-card">
        <h2><QrCode size={18} className="mr-1 inline" aria-hidden />Entrada · {formatCents(sale.entry_cents)}</h2>
        {entryPaid ? <p className="sale-complete-note"><CheckCircle2 size={16} /> Entrada recebida{sale.entry_paid_at ? ` em ${formatDateTime(sale.entry_paid_at)}` : ""}.</p>
          : sale.entry_status === "cancelled" ? <p className="status-explainer">Entrada cancelada.</p>
          : canSensitive ? <EntryPaymentOptions sale={sale} applicationId={application.id} action={createSaleEntryPix} returnQuery={listQuery} automatic={automatic} automaticAvailable={sale.payment_frequency === "monthly" || sale.payment_frequency === "weekly"} /> : <p className="status-explainer">Seu acesso não permite cobrar a entrada. Fale com o responsável da loja.</p>}
      </section>}
    </>}
    </div>
    <aside className="lv-sticky lv-stack" aria-label="Resumo da venda">
      {sale && <section className="chronicle-widget request-card">
        <div className="chronicle-widget-header"><h2>Condições da venda</h2></div>
        <dl className="request-facts request-facts-column">
            <div><dt>Parcelas</dt><dd>{sale.installment_count} × {formatCents(sale.installment_cents)}</dd></div>
            <div><dt>Frequência</dt><dd>{frequencyLabel(sale.payment_frequency)}</dd></div>
            <div><dt>Entrada</dt><dd>{sale.entry_cents > 0 ? `${formatCents(sale.entry_cents)} · ${entryPaid ? "paga" : sale.entry_status === "cancelled" ? "cancelada" : sale.entry_charge_method === "store_pix" ? "recebida na loja, envio pendente" : "pendente"}` : "Sem entrada"}</dd></div>
            {delivery?.delivered_on && <div><dt>Entrega registrada</dt><dd>{formatDay(delivery.delivered_on)}</dd></div>}
        </dl>
      </section>}
      <details className="chronicle-widget request-card request-disclosure">
        <summary>Guia da venda</summary>
        <div className="request-guide-content">
          <ul className="lv-need">
            <li><CheckCircle2 size={15} aria-hidden /> Confira o documento com foto do cliente</li>
            <li><CheckCircle2 size={15} aria-hidden /> O cliente aceita o contrato pelo QR ou no balcão</li>
            <li><CheckCircle2 size={15} aria-hidden /> Entregue o carnê só depois do aceite</li>
          </ul>
          <div className="lv-side-links"><Link className="ob-chip" href="/loja/tutorial/concluir-venda" target="_blank" rel="noreferrer">Guia: concluir a venda</Link><Link className="ob-chip" href="/loja/tutorial/aceite-do-contrato" target="_blank" rel="noreferrer">Guia: aceite</Link></div>
        </div>
      </details>
    </aside>
    </div>
    {sale && <SaleProgress steps={steps} />}
  </div>;
}
