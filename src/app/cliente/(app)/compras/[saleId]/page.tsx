import { ModalAction } from "@/components/modal-action";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CheckCircle2, ChevronRight, FileSignature, Headset, Package, ReceiptText, RefreshCcw, Store, Wallet } from "lucide-react";
import { customerPaymentsAllowed, customerRpc, customerToken, openItems, paymentUpdatePendingSales, proofPendingSales, purchaseOutstandingCents, purchaseReceiptDate, recentPayments, requireCustomerOverview } from "@/lib/customer/session";
import { caseStatus, type CaseAftersale, type CasePage } from "@/lib/case-followup-types";
import { PAYMENT_FREQUENCY_LABELS, isPaymentFrequency } from "@/lib/billing/payment-terms";
import { Carne, Progress, Stars } from "../../progress";
import { AppContractAccept } from "../../contract-accept";
import { ContractDocument } from "@/components/contracts/contract-document";
import { AcceptSuccess, ContractBrief, type ContractFacts } from "../../contract-flow";
import { PushToggle } from "@/components/push-toggle";
import { vapidPublicKey } from "@/lib/push/send";
import { dayLong, dayShort, daysLate, localDay, money } from "../../format";
import { InstallmentPix } from "../../installment-pix";
import { getBankConfig } from "@/lib/bank/asaas";
import { loadSalePayoff } from "@/lib/bank/payoff-charge";
import { PayCard } from "../../pay-card";
import { BundlePix } from "../../bundle-pix";
import { AgreementOffers } from "../../agreement-offers";
import { ListenContract } from "../../listen-contract";
import { SensitiveText } from "../../sensitive-text";
import { ReloadButton } from "../../reload-button";
import { ratePurchase } from "@/app/actions/wave2";
import { reportUnrecognizedPurchase } from "../../atendimento/actions";
import { paymentListHref, purchaseListQuery, requestThreadHref, supportHref } from "../../navigation.mjs";
import { homePaymentFocus } from "../../payment-state";
import { PixAutomaticStatus } from "./pix-automatic-status";

const PERIOD: Record<string, string> = { monthly: "ao mês", weekly: "por semana", fortnightly: "por quinzena" };
const DELIVERY_STATES = new Set(["sent_to_lab", "ready_for_pickup", "picked_up", "delivery_scheduled", "delivered"]);
const percent = (bps: number) => `${(bps / 100).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%`;
const addMonths = (day: string, months: number) => { const date = new Date(`${day}T12:00:00Z`); date.setUTCMonth(date.getUTCMonth() + months); return date.toISOString().slice(0, 10); };

/** One purchase: summary, entry, installments (pay any of them), agreement and contract. */
export default async function CustomerPurchasePage({ params, searchParams }: { params: Promise<{ saleId: string }>; searchParams: Promise<{ avaliacao?: string; naoreconheco?: string; oferta?: string; aceito?: string; entrada?: string; parcela?: string; q?: string | string[]; status?: string | string[]; periodo?: string | string[] }> }) {
  const { saleId } = await params;
  const query = await searchParams;
  const { avaliacao: rated, naoreconheco: unrecognized, oferta: offerResult, aceito: accepted, entrada: entryIssue } = query;
  const listQuery = purchaseListQuery(query).toString();
  const overview = await requireCustomerOverview();
  const purchase = overview.purchases.find((item) => item.sale_id === saleId);
  if (!purchase) notFound();
  const agreementCurrent = purchase.agreement?.status === "active" || purchase.agreement?.status === "completed";
  const currentInstallments = agreementCurrent ? purchase.agreement!.installments : purchase.installments;
  const paid = currentInstallments.filter((item) => item.status === "paid");
  const open = openItems(overview).filter((item) => item.purchase.sale_id === saleId);
  const openCents = purchaseOutstandingCents(purchase);
  const originalHistory = purchase.installments.filter((item) => purchase.status === "cancelled" || item.status === "paid" || item.status === "cancelled" || item.renegotiated);
  const installmentFocus = typeof query.parcela === "string" && /^[1-9]\d?$/.test(query.parcela) ? Number(query.parcela) : null;
  const agreementHistory = (purchase.agreement?.installments ?? []).filter((item) => purchase.status === "cancelled" || item.status !== "open");
  const token = await customerToken();
  const contractAllowsPayments = customerPaymentsAllowed(purchase);
  const pixAutomaticEnvironment = process.env.ASAAS_ENV;
  // Demo mode has no token: the payoff card is hidden there.
  const [extras, payoff, contractText, aftersales, pixAutomaticStatus] = await Promise.all([
    token ? customerRpc<{ store_address: string | null; store_phone: string | null; delivered_on: string | null; scheduled_on: string | null; warranty_months: number | null; product_serial: string | null; entry_paid_at: string | null; contract_accepted_at: string | null }>("customer_purchase_extras", { p_token: token, p_sale_id: saleId }) : null,
    token && purchase.status === "active" && contractAllowsPayments ? loadSalePayoff(token, saleId) : null,
    token && purchase.contract
      ? customerRpc<{ body: string; cash_price_cents?: number | null }>("customer_contract", { p_token: token, p_sale_id: saleId })
      : Promise.resolve(purchase.contract?.body ? { body: purchase.contract.body, cash_price_cents: null } : null),
    token ? customerRpc<CasePage<CaseAftersale>>("case_followup_aftersales", { p_token: token, p_page: 1, p_sale_id: saleId, p_status: "all" }) : null,
    token && purchase.status === "active" && purchase.contract?.status === "accepted"
      && (pixAutomaticEnvironment === "sandbox" || pixAutomaticEnvironment === "production")
      ? customerRpc<string>("customer_pix_automatic_status", { p_token: token, p_sale_id: saleId, p_environment: pixAutomaticEnvironment }) : null,
  ]);
  const delivery = aftersales?.items.filter((item) => DELIVERY_STATES.has(item.status))
    .sort((a, b) => (b.updated_at ?? b.created_at).localeCompare(a.updated_at ?? a.created_at))[0];
  const deliveryLabel = delivery ? caseStatus(delivery.status) : extras?.delivered_on ? "Produto entregue" : extras?.scheduled_on ? "Entrega agendada" : "Entregas, trocas e devoluções";
  const aftersalesHref = `/cliente/pos-venda?compra=${saleId}${delivery ? `&evento=${delivery.id}#caso-${delivery.id}` : ""}`;
  const warrantyEnd = extras?.delivered_on && extras.warranty_months ? addMonths(extras.delivered_on, extras.warranty_months) : null;
  const timeline = [
    { at: localDay(purchase.created_at), text: `Compra na ${purchase.store}` },
    ...(extras?.entry_paid_at ? [{ at: localDay(extras.entry_paid_at), text: "Entrada paga" }] : []),
    ...(extras?.contract_accepted_at ? [{ at: localDay(extras.contract_accepted_at), text: "Contrato aceito" }] : []),
    ...(extras?.delivered_on ? [{ at: extras.delivered_on, text: "Produto entregue" }] : extras?.scheduled_on ? [{ at: extras.scheduled_on, text: "Entrega agendada" }] : []),
    ...purchase.installments.filter((item) => item.status === "paid" && item.paid_at).map((item) => ({ at: localDay(item.paid_at!), text: `Parcela ${item.number} paga` })),
    ...(purchase.agreement?.created_at ? [{ at: localDay(purchase.agreement.created_at), text: `Acordo de renegociação feito (${money(purchase.agreement.total_cents)})` }] : []),
    ...(purchase.agreement?.installments ?? []).filter((item) => item.status === "paid" && item.paid_at).map((item) => ({ at: localDay(item.paid_at!), text: item.is_entry ? "Entrada do acordo paga" : `Parcela ${item.number} do acordo paga` })),
    ...(purchase.agreement?.status === "completed" ? [{ at: localDay([...(purchase.agreement.installments ?? [])].map((item) => item.paid_at ?? "").sort().at(-1) || purchase.created_at), text: "Acordo concluído" }] : []),
  ].sort((a, b) => a.at.localeCompare(b.at));
  const reviewSales = proofPendingSales(overview);
  const updatingSales = paymentUpdatePendingSales(overview);
  const proofPending = reviewSales.has(purchase.sale_id);
  const paymentUpdatePending = updatingSales.has(purchase.sale_id);
  const proofRequest = overview.requests.find((item) => (item.sale_id === saleId || item.protocol === purchase.protocol) && item.kind === "comprovante" && item.status === "open");
  const paymentsPaused = proofPending || paymentUpdatePending;
  const received = recentPayments(overview).filter((item) => item.saleId === purchase.sale_id);
  const justPaid = new Set(received.map((item) => item.label));
  const receipt = (query: string) => `/api/cliente/documento?tipo=recibo&compra=${purchase.sale_id}&${query}`;
  const lateRates = { fee_bps: purchase.late_fee_bps ?? undefined, interest_bps: purchase.late_interest_monthly_bps ?? undefined };
  // Several overdue installments can be paid with one Pix (total computed by the database when it is generated).
  const overdue = purchase.status === "active" ? purchase.installments.filter((item) => item.status !== "paid" && item.status !== "cancelled" && !item.renegotiated && item.due_on < overview.today) : [];

  const contractPending = purchase.status === "active" && purchase.contract?.status === "pending";
  // Right after the acceptance (?aceito=1) the success screen carries the entry Pix, so the entry card is not repeated below.
  const justAccepted = accepted === "1" && purchase.status === "active" && purchase.contract?.status === "accepted";
  const entryReceivedByStore = purchase.entry_cents > 0 && purchase.entry_status === "pending" && purchase.entry_charge_method === "store_pix";
  const entryPending = purchase.entry_cents > 0 && purchase.entry_status === "pending" && !entryReceivedByStore;
  const entryPaidAt = purchase.entry_paid_at ?? extras?.entry_paid_at;
  const firstOpen = open.find((item) => item.label !== "Entrada");
  const dueDates = purchase.installments.map((item) => item.due_on).sort();
  const facts: ContractFacts = {
    cashPriceCents: contractText?.cash_price_cents,
    saleCents: purchase.sale_amount_cents, entryCents: purchase.entry_cents, count: purchase.installment_count, totalInstallmentsCents: purchase.total_installments_cents,
    installmentCents: Math.max(0, ...purchase.installments.map((item) => item.amount_cents)),
    firstDue: dueDates[0] ?? null, lastDue: dueDates.at(-1) ?? null, frequency: isPaymentFrequency(purchase.frequency) ? PAYMENT_FREQUENCY_LABELS[purchase.frequency] : null,
    feeBps: purchase.late_fee_bps ?? undefined, interestBps: purchase.late_interest_monthly_bps ?? undefined,
  };
  const pushKey = vapidPublicKey();
  const pixEnabled = Boolean(getBankConfig());
  const payable = justAccepted && entryPending ? open.filter((item) => item.label !== "Entrada") : open;
  const priority = homePaymentFocus(payable, reviewSales, updatingSales, pixEnabled);
  const prioritized = priority ? [priority.item, ...payable.filter((item) => item !== priority.item)] : payable;
  const originalTotal = Number(purchase.entry_cents) + Number(purchase.total_installments_cents);
  const originalAddon = Math.max(0, originalTotal - Number(purchase.sale_amount_cents));
  const paymentList = paymentListHref({ status: open.some((item) => item.late) ? "atraso" : "aberto", purchase: saleId });
  const paidList = paymentListHref({ status: "pagos", purchase: saleId });
  const contractBlock = purchase.contract && <details className="capp-card capp-fold" id="contrato" open={contractPending}>
        <summary><FileSignature size={18} aria-hidden /><span>{contractPending ? "Ler e aceitar contrato" : "Ver contrato"}</span>{purchase.contract.status === "accepted" && <span className="capp-pill is-good">Aceito</span>}<ChevronRight size={17} aria-hidden /></summary><div className="capp-fold-body">
        {purchase.contract.status === "accepted"
          ? purchase.contract.accepted_at && <p className="capp-muted"><CheckCircle2 size={14} className="inline" aria-hidden /> Você aceitou em {dayLong(localDay(purchase.contract.accepted_at))}.</p>
          : contractPending && <p className="capp-muted">Confira o valor e as condições. Depois de ler o contrato completo, confirme o aceite para liberar os pagamentos.</p>}
        {!contractText?.body && <><p className="capp-muted" role="status">Não foi possível carregar o contrato.</p><ReloadButton /></>}
        {contractText?.body && <>
        <ContractBrief facts={facts} accepted={purchase.contract.status === "accepted"} />
        <ContractDocument body={contractText.body} pdfHref={`/api/cliente/contrato/${purchase.sale_id}`} accepted={purchase.contract.status === "accepted"} />
        <ListenContract text={contractText.body} />
        {contractPending && <AppContractAccept saleId={purchase.sale_id} sha256={purchase.contract.sha256} defaultName={overview.name ?? ""} listQuery={listQuery} />}
        </>}
      </div></details>;

  const pendingCards = prioritized.map((item, index) => <PayCard key={item.key} id={item.number === undefined ? undefined : `parcela-${item.number}`} title={item.label}
        due_on={item.due_on} amount_cents={item.amount_cents} state={item.late ? "late" : "open"} highlight={index === 0}
        today={overview.today} lateDays={item.late ? daysLate(item.due_on, overview.today) : undefined}
        boleto_url={item.boleto_url} digitable_line={item.digitable_line} has_boleto_charge={item.has_boleto_charge} pix={item.pix} pixExpiresAt={item.purchase.entry_pix_expires_at}
        pixFor={item.number !== undefined ? { saleId, number: item.number } : item.agreementNumber !== undefined ? { saleId, number: item.agreementNumber, agreement: true } : undefined}
        saleId={saleId} proofPending={proofPending} proofHref={index === 0 ? requestThreadHref(proofRequest?.id) : undefined} paymentUpdatePending={paymentUpdatePending}
        lateCharges={item.late && item.original_cents !== undefined && item.amount_cents > item.original_cents ? { original_cents: item.original_cents, ...lateRates } : undefined} />);

  return <>
    <Link href={listQuery ? `/cliente/compras?${listQuery}` : "/cliente/compras"} className="capp-back"><ArrowLeft size={16} aria-hidden /> Voltar às compras</Link>
    <section className="capp-finance-feature">
      <p className="capp-summary-store"><Store size={14} aria-hidden /> {purchase.store}</p>
      <h1 className="capp-title">{purchase.product}</h1>
      <p className="capp-muted">Protocolo {purchase.protocol} · {dayLong(localDay(purchase.created_at))}</p>
      <div className="capp-finance-feature-head"><span className="capp-muted">Saldo em aberto hoje</span><span className={`capp-pill ${purchase.status === "cancelled" ? "" : open.some((item) => item.late) ? "is-bad" : openCents > 0 ? "is-info" : "is-good"}`}>{purchase.status === "cancelled" ? "Compra cancelada" : contractPending ? "Contrato pendente" : openCents > 0 ? agreementCurrent ? "Acordo em andamento" : "Compra em andamento" : "Compra quitada"}</span></div>
      <strong className="capp-finance-amount sensitive-value">{money(openCents)}</strong>
      {currentInstallments.length > 0 && (currentInstallments.length <= 24
        ? <Carne statuses={currentInstallments.map((item) => item.status)} text={`${paid.length} de ${currentInstallments.length} ${agreementCurrent ? "pagamentos do acordo pagos" : "parcelas pagas"}`} />
        : <Progress large value={paid.length} max={currentInstallments.length} text={`${paid.length} de ${currentInstallments.length} ${agreementCurrent ? "pagamentos do acordo pagos" : "parcelas pagas"}`} />)}
      {currentInstallments.length > 0 && <p className="capp-muted">{paid.length} de {currentInstallments.length} {agreementCurrent ? "pagamentos do acordo pagos" : "parcelas pagas"}.{agreementCurrent && purchase.agreement?.installments.some((item) => item.is_entry) && " A contagem inclui a entrada do acordo."}</p>}
    </section>
    {received.length > 0 && <p className="capp-toast is-good" role="status"><CheckCircle2 size={16} className="inline" aria-hidden /> Pagamento recebido: {received.map((item) => item.label).join(", ")}. Obrigado!</p>}
    {purchase.status === "cancelled" && <p className="form-error" role="alert">Esta compra foi cancelada. Não pague os boletos dela.</p>}
    {entryReceivedByStore && <p className="capp-toast is-info" role="status">Entrada de {money(purchase.entry_cents)} recebida pela loja. Não pague novamente; o repasse à CredCompras está pendente.</p>}

    {justAccepted && <AcceptSuccess entry={entryPending && !paymentsPaused ? { cents: purchase.entry_cents, pix: purchase.entry_pix, expiresAt: purchase.entry_pix_expires_at, issue: entryIssue } : null}
      firstDue={firstOpen ? { dueOn: firstOpen.due_on, cents: firstOpen.amount_cents } : null}
      carneHref="#parcelas" calendarHref="/api/cliente/calendario" poll
      reminders={<>{pushKey && token && <div className="capp-list"><PushToggle area="customer" publicKey={pushKey} /></div>}<a className="acc-btn" href="/cliente/seguranca#lembretes">Escolher quantos dias antes avisar</a></>} />}

    {contractPending && contractBlock}
    {proofPending && pendingCards.length === 0 && <p className="capp-toast is-info" role="status">Seu comprovante está em análise. Aguarde a resposta antes de pagar novamente. <Link href={requestThreadHref(proofRequest?.id)} className="action-control">Acompanhar no Atendimento</Link></p>}
    {paymentUpdatePending && !proofPending && pendingCards.length === 0 && <p className="capp-toast is-info" role="status">Estamos atualizando as cobranças desta compra. Aguarde antes de tentar pagar novamente.</p>}
    {entryPending && !paymentsPaused && !justAccepted && contractAllowsPayments && !purchase.entry_pix && <p className="capp-toast is-info" role="status">A entrada ainda não tem uma cobrança disponível. Atualize esta página ou <Link href={supportHref("duvida", saleId, "Entrada")} className="action-control">fale com o Atendimento sobre a entrada</Link>.</p>}
    {!contractAllowsPayments && openCents > 0 && <p className="capp-toast is-info" role="status">{contractPending ? "Aceite o contrato acima para liberar os pagamentos desta compra." : "O contrato desta compra ainda não está disponível para pagamento. Fale com a loja antes de pagar."}</p>}
    <PixAutomaticStatus status={pixAutomaticStatus} />

    {pendingCards.length > 0 && <section id="parcelas" className="capp-finance-section" aria-labelledby="purchase-payment-title">
      <div className="capp-section-head"><h2 id="purchase-payment-title">{priority?.kind === "ready" ? "Próximo pagamento" : "Acompanhar pagamento"}</h2></div>
      {agreementCurrent && <p className="capp-muted">Veja os pagamentos em aberto do acordo e as parcelas originais que continuam vigentes. As parcelas substituídas estão no histórico.</p>}
      {pendingCards[0]}
    </section>}

    {!contractPending && contractBlock}

    {pendingCards.length > 1 && <details className="capp-card capp-fold" open={prioritized.slice(1).some((item) => item.number === installmentFocus)}>
      <summary>Outros pagamentos em aberto ({pendingCards.length - 1}) <ChevronRight size={17} aria-hidden /></summary>
      <div className="capp-fold-body">{pendingCards.slice(1)}</div>
    </details>}

    <nav className="capp-finance-links" aria-label="Ferramentas desta compra">
      {token && purchase.contract?.status === "accepted" && contractText?.body && <a href={`/api/cliente/contrato/${saleId}`} className="capp-row"><span className="capp-row-icon"><FileSignature size={18} aria-hidden /></span><span className="capp-row-main"><strong>Baixar contrato assinado</strong><small>PDF desta compra</small></span><ChevronRight size={16} aria-hidden /></a>}
      {open.length > 0 && <Link href={paymentList} className="capp-row"><span className="capp-row-icon"><Wallet size={18} aria-hidden /></span><span className="capp-row-main"><strong>Ver pagamentos</strong><small>Filtrar por esta compra</small></span><ChevronRight size={16} aria-hidden /></Link>}
      <Link href={paidList} className="capp-row"><span className="capp-row-icon"><ReceiptText size={18} aria-hidden /></span><span className="capp-row-main"><strong>Histórico e recibos</strong><small>Pagamentos e conferências desta compra</small></span><ChevronRight size={16} aria-hidden /></Link>
      {purchaseReceiptDate(purchase) && <a href={`/api/cliente/documento?tipo=compra&compra=${purchase.sale_id}`} className="capp-row"><span className="capp-row-icon"><FileSignature size={18} aria-hidden /></span><span className="capp-row-main"><strong>Comprovante da compra em PDF</strong><small>Valores e data do aceite</small></span><ChevronRight size={16} aria-hidden /></a>}
      <Link href={aftersalesHref} className="capp-row"><span className="capp-row-icon"><Package size={18} aria-hidden /></span><span className="capp-row-main"><strong>{deliveryLabel}</strong><small>Acompanhar pós-venda desta compra</small></span><ChevronRight size={16} aria-hidden /></Link>
      <Link href={supportHref("duvida", saleId)} className="capp-row"><span className="capp-row-icon"><Headset size={18} aria-hidden /></span><span className="capp-row-main"><strong>Falar sobre esta compra</strong><small>Envie uma mensagem pelo Atendimento.</small></span><ChevronRight size={16} aria-hidden /></Link>
      {purchase.status === "active" && openCents > 0 && <Link href={`/cliente/negociar?compra=${saleId}`} className="capp-row"><span className="capp-row-icon"><RefreshCcw size={18} aria-hidden /></span><span className="capp-row-main"><strong>Renegociar</strong><small>Simular condições para este saldo</small></span><ChevronRight size={16} aria-hidden /></Link>}
    </nav>

    {payoff && !paymentsPaused && <section className="capp-finance-feature capp-payoff capp-finance-anchor" id="quitacao" aria-labelledby="payoff-title">
      <h2 id="payoff-title">Quitar os pagamentos em aberto</h2>
      <p className="capp-big"><span className="sensitive-value">{money(payoff.amount_cents)}</span></p>
      <dl className="capp-finance-breakdown">
        <div><dt>Saldo das parcelas</dt><dd className="sensitive-value">{money(payoff.items.reduce((sum, item) => sum + item.amount_cents, 0))}</dd></div>
        <div><dt>Multa e juros vencidos</dt><dd className="sensitive-value">{money(payoff.items.reduce((sum, item) => sum + item.late_charges_cents, 0))}</dd></div>
        <div><dt>Desconto por antecipação</dt><dd className="sensitive-value">{money(payoff.discount_cents)}</dd></div>
      </dl>
      <details className="capp-details"><summary className="disclosure-button">Ver o cálculo por parcela</summary>
        <ul className="capp-bullets">{payoff.items.map((item) => <li key={item.installment_id}>
          Parcela {item.installment_number} · vence {dayShort(item.due_on)}: <span className="sensitive-value">{money(item.amount_cents)}</span>
          {item.late_charges_cents > 0 && <> + <span className="sensitive-value">{money(item.late_charges_cents)}</span> de multa e juros</>}
          {item.discount_cents > 0 && <> − <span className="sensitive-value">{money(item.discount_cents)}</span> de acréscimo</>} = <strong className="sensitive-value">{money(item.pay_cents)}</strong>
        </li>)}</ul>
      </details>
      {pixEnabled
        ? <><InstallmentPix saleId={purchase.sale_id} primary label="Gerar Pix da quitação" /><p className="capp-pay-hint">O valor vale para hoje. Quando o Pix for pago, a baixa de todas as parcelas é automática.</p></>
        : <Link className="capp-button is-secondary" href={`/cliente/atendimento?assunto=renegociacao&compra=${purchase.sale_id}`}>Pedir a quitação no Atendimento</Link>}
    </section>}

    {contractAllowsPayments && <AgreementOffers token={token} saleId={purchase.sale_id} result={offerResult} />}

      {contractAllowsPayments && token && overdue.length >= 2 && !paymentsPaused && pixEnabled && <details className="capp-card capp-fold scroll-mt-28" id="vencidas-juntas">
      <summary>Pagar vencidas juntas <ChevronRight size={17} aria-hidden /></summary>
      <div className="capp-fold-body">
      <p className="capp-muted">Um só Pix para as parcelas em atraso que você escolher.</p>
      <BundlePix saleId={purchase.sale_id} items={overdue.map((item) => ({ number: item.number, label: `Parcela ${item.number} de ${purchase.installment_count}`, detail: `Venceu ${dayShort(item.due_on)} · ${money(item.updated_cents ?? item.amount_cents)} hoje` }))} />
      </div>
    </details>}

    {purchase.entry_cents > 0 && purchase.entry_status === "paid" && <section className="capp-finance-feature" aria-labelledby="purchase-paid-entry-title">
      <div className="capp-finance-feature-head"><h2 id="purchase-paid-entry-title">Entrada paga</h2><strong className="sensitive-value">{money(purchase.entry_cents)}</strong></div>
      <p className="capp-muted">{entryPaidAt ? <>Pagamento registrado em <time dateTime={localDay(entryPaidAt)}>{dayLong(localDay(entryPaidAt))}</time>.</> : "Data do pagamento não informada."}</p>
      <a href={receipt("entrada=1")} className="capp-button is-secondary"><ReceiptText size={16} aria-hidden /> Baixar recibo da entrada</a>
    </section>}

    {Boolean(purchase.bundle_receipts?.length) && <section className="capp-finance-section">
      <h2>Pix de várias parcelas</h2>
      {purchase.bundle_receipts?.map(bundle => <p key={bundle.id}><a className="table-link" href={receipt(`lote=${bundle.id}`)}>
        Recibo das parcelas {bundle.items.map(item => item.number).join(", ")}
      </a> · <span className="sensitive-value">{money(bundle.paid_amount_cents)}</span></p>)}
    </section>}

    {originalHistory.length > 0 && <details className="capp-card capp-fold" open={originalHistory.some((item) => item.number === installmentFocus)}>
      <summary>Histórico das parcelas originais <ChevronRight size={17} aria-hidden /></summary><div className="capp-fold-body">
      {agreementCurrent && <p className="capp-muted">As parcelas marcadas como “No acordo” foram substituídas. Consulte as cobranças vigentes acima.</p>}
      {originalHistory.map((item) => {
        const state = item.status === "paid" ? "paid" : purchase.status !== "cancelled" && item.renegotiated ? "agreement" : "cancelled";
        return <PayCard key={item.number} id={`parcela-${item.number}`} title={`Parcela ${item.number} de ${purchase.installment_count}`} due_on={item.due_on}
          amount_cents={item.status === "paid" ? item.paid_amount_cents ?? item.amount_cents : item.amount_cents}
          justPaid={item.status === "paid" && justPaid.has(`Parcela ${item.number}/${purchase.installment_count}`)} receiptHref={item.status === "paid" ? receipt(`parcela=${item.number}`) : undefined}
          state={state} paidText={item.paid_at ? `Paga em ${dayLong(localDay(item.paid_at))}` : "Paga"} />;
      })}
    </div></details>}

    {purchase.agreement && <details className="capp-card capp-fold">
      <summary>Histórico do acordo <ChevronRight size={17} aria-hidden /></summary><div className="capp-fold-body"><p className="capp-muted">Total do acordo: <span className="sensitive-value">{money(purchase.agreement.total_cents)}</span>. {purchase.agreement.status === "completed" ? "Acordo concluído." : purchase.agreement.status === "active" ? "Os pagamentos em aberto aparecem acima." : "Consulte as parcelas vigentes antes de pagar."}</p>
      {purchase.agreement.original_cents !== undefined && <dl className="capp-finance-breakdown">
        <div><dt>Parcelas incluídas antes do acordo</dt><dd className="sensitive-value">{money(purchase.agreement.original_cents)}</dd></div>
        <div><dt>Encargos de atraso</dt><dd className="sensitive-value">{money(purchase.agreement.late_charges_cents ?? 0)}</dd></div>
        <div><dt>Desconto aplicado</dt><dd className="sensitive-value">{money(purchase.agreement.discount_cents ?? 0)}</dd></div>
      </dl>}
      {purchase.agreement.status === "active" && <ul className="capp-bullets">{purchase.agreement.installments.filter((item) => item.status === "open").map((item) => <li key={item.number}>
        {item.is_entry ? "Entrada" : `Parcela ${item.number}`} · {dayShort(item.due_on)} · <span className="sensitive-value">{money(item.amount_cents)}</span>
      </li>)}</ul>}
      {agreementHistory.length === 0 && <p className="capp-muted">Os pagamentos registrados do acordo aparecerão aqui.</p>}
      {agreementHistory.map((item) => {
        const label = item.is_entry ? "Entrada do acordo" : `Acordo ${item.number}`;
        return <PayCard key={item.number} title={item.is_entry ? "Entrada do acordo" : `Parcela ${item.number} do acordo`} due_on={item.due_on} amount_cents={item.status === "paid" ? item.paid_amount_cents ?? item.amount_cents : item.amount_cents}
          justPaid={item.status === "paid" && justPaid.has(label)} receiptHref={item.status === "paid" ? receipt(`acordo=${item.number}`) : undefined}
          state={item.status === "paid" ? "paid" : "cancelled"} paidText={item.paid_at ? `Paga em ${dayLong(localDay(item.paid_at))}` : "Paga"} />;
      })}
    </div></details>}

    <details className="capp-card capp-fold"><summary>Como foi calculado o total da compra <ChevronRight size={17} aria-hidden /></summary><div className="capp-fold-body">
      <p className="capp-muted">Condições originais do contrato. O saldo de hoje pode incluir encargos de atraso ou pagamentos do acordo.</p>
      <dl className="capp-finance-breakdown">
        <div><dt>Valor da compra</dt><dd className="sensitive-value">{money(purchase.sale_amount_cents)}</dd></div>
        <div><dt>Acréscimo do parcelamento</dt><dd className="sensitive-value">{money(originalAddon)}</dd></div>
        {purchase.addon_rate_bps !== undefined && purchase.addon_rate_bps > 0 && <div><dt>Taxa aplicada no contrato</dt><dd>{percent(purchase.addon_rate_bps)} {PERIOD[purchase.frequency] ?? "por parcela"}</dd></div>}
        <div><dt>Entrada</dt><dd className="sensitive-value">{money(purchase.entry_cents)}</dd></div>
        <div><dt>Total em {purchase.installment_count} parcelas · {isPaymentFrequency(purchase.frequency) ? PAYMENT_FREQUENCY_LABELS[purchase.frequency] : purchase.frequency}</dt><dd className="sensitive-value">{money(purchase.total_installments_cents)}</dd></div>
        <div><dt>Total original, com entrada</dt><dd className="sensitive-value">{money(originalTotal)}</dd></div>
      </dl>
    </div></details>
    {extras && <details className="capp-card capp-fold">
      <summary>Produto e loja <ChevronRight size={17} aria-hidden /></summary><div className="capp-fold-body">
      <div className="capp-grid">
        {extras.product_serial && <div><span>Série / modelo</span><strong>{extras.product_serial}</strong></div>}
        {warrantyEnd && <div><span>Garantia até</span><strong>{dayLong(warrantyEnd)}</strong></div>}
        {extras.store_phone && <div><span>Telefone da loja</span><strong>{extras.store_phone}</strong></div>}
        {extras.store_address && <div><span>Endereço</span><strong>{extras.store_address}</strong></div>}
      </div>
      <div className="capp-pay-actions">
        {(extras.store_phone ?? "").replace(/\D/g, "").length >= 10 && <a className="capp-button is-secondary" href={`https://wa.me/55${(extras.store_phone ?? "").replace(/\D/g, "")}`} target="_blank" rel="noreferrer">Falar com a loja</a>}
        {extras.store_address && <a className="capp-button is-secondary" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${purchase.store} ${extras.store_address}`)}`} target="_blank" rel="noreferrer">Ver no mapa</a>}
      </div>
    </div></details>}
    <details className="capp-card capp-fold">
      <summary>Linha do tempo <ChevronRight size={17} aria-hidden /></summary><div className="capp-fold-body">
      <ol className="capp-timeline">{timeline.map((event, index) => <li key={index}><span>{dayLong(event.at)}</span><SensitiveText>{event.text}</SensitiveText></li>)}</ol>
    </div></details>

    {purchase.status !== "cancelled" && <details className="capp-card capp-fold" open={Boolean(rated)}>
      <summary>Avalie esta compra <ChevronRight size={17} aria-hidden /></summary><div className="capp-fold-body">
      {rated === "erro" && <p className="capp-toast is-bad" role="alert">Não foi possível enviar a avaliação. Tente novamente.</p>}
      {rated === "1" ? <p className="capp-toast is-good" role="status">Obrigado pela avaliação!</p> : <form action={ratePurchase} className="capp-form">
        <input type="hidden" name="sale_id" value={purchase.sale_id} />
        <Stars name="store_stars" legend="Atendimento da loja" required />
        <Stars name="service_stars" legend="Atendimento da CredCompras" required />
        <label htmlFor="rate-comment">Comentário (opcional)</label><textarea id="rate-comment" name="comment" rows={2} maxLength={1000} />
        <button className="capp-button is-secondary" type="submit">Enviar avaliação</button>
      </form>}
    </div></details>}
    <section id="nao-reconheco">
      {unrecognized === "ok"
        ? <p className="capp-toast is-good" role="status">Recebemos o seu aviso. Vamos analisar e falar com você. Não compartilhe códigos com ninguém.</p>
        : <ModalAction label="Não reconheço esta compra" title="Não reconheço esta compra" triggerClassName="capp-button is-secondary" tone="danger" defaultOpen={Boolean(unrecognized)}>
          {unrecognized && <p className="capp-toast is-bad" role="alert">{unrecognized === "too_many" ? "Muitos pedidos hoje. Aguarde o nosso contato." : "Explique em poucas palavras (mínimo 3 letras)."}</p>}
          <form action={reportUnrecognizedPurchase} className="capp-form">
            <input type="hidden" name="sale_id" value={purchase.sale_id} />
            <p className="capp-muted">Se você não fez esta compra, avise a CredCompras. Vamos analisar e falar com você. Não compartilhe códigos com ninguém.</p>
            <label htmlFor="unrecognized-message">O que aconteceu?</label>
            <textarea id="unrecognized-message" name="message" rows={3} required minLength={3} maxLength={2000} placeholder="Ex.: não comprei nada nessa loja." />
            <button className="capp-button is-secondary" type="submit">Confirmar: não reconheço esta compra</button>
          </form>
        </ModalAction>}
    </section>
  </>;
}
