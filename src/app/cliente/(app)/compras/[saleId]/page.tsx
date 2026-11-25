import { ModalAction } from "@/components/modal-action";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CheckCircle2, ChevronRight, FileSignature, Headset, Store } from "lucide-react";
import { customerPaymentsAllowed, customerRpc, customerToken, openItems, paymentUpdatePendingSales, proofPendingSales, purchaseOutstandingCents, recentPayments, requireCustomerOverview } from "@/lib/customer/session";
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

const PERIOD: Record<string, string> = { monthly: "ao mês", weekly: "por semana", fortnightly: "por quinzena" };
const percent = (bps: number) => `${(bps / 100).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%`;
const addMonths = (day: string, months: number) => { const date = new Date(`${day}T12:00:00Z`); date.setUTCMonth(date.getUTCMonth() + months); return date.toISOString().slice(0, 10); };

/** One purchase: summary, entry, installments (pay any of them), agreement and contract. */
export default async function CustomerPurchasePage({ params, searchParams }: { params: Promise<{ saleId: string }>; searchParams: Promise<{ avaliacao?: string; naoreconheco?: string; oferta?: string; aceito?: string }> }) {
  const { saleId } = await params;
  const { avaliacao: rated, naoreconheco: unrecognized, oferta: offerResult, aceito: accepted } = await searchParams;
  const overview = await requireCustomerOverview();
  const purchase = overview.purchases.find((item) => item.sale_id === saleId);
  if (!purchase) notFound();
  const agreementCurrent = purchase.agreement?.status === "active" || purchase.agreement?.status === "completed";
  const currentInstallments = agreementCurrent ? purchase.agreement!.installments : purchase.installments;
  const paid = currentInstallments.filter((item) => item.status === "paid");
  const open = openItems(overview).filter((item) => item.purchase.sale_id === saleId);
  const openCents = purchaseOutstandingCents(purchase);
  const originalHistory = purchase.installments.filter((item) => purchase.status === "cancelled" || item.status === "paid" || item.status === "cancelled" || item.renegotiated);
  const agreementHistory = (purchase.agreement?.installments ?? []).filter((item) => purchase.status === "cancelled" || item.status !== "open");
  const token = await customerToken();
  const contractAllowsPayments = customerPaymentsAllowed(purchase);
  // Demo mode has no token: the payoff card is hidden there.
  const [extras, payoff, contractText] = await Promise.all([
    customerRpc<{ store_address: string | null; store_phone: string | null; delivered_on: string | null; scheduled_on: string | null; warranty_months: number | null; product_serial: string | null; entry_paid_at: string | null; contract_accepted_at: string | null }>("customer_purchase_extras", { p_token: token!, p_sale_id: saleId }),
    token && purchase.status === "active" && contractAllowsPayments ? loadSalePayoff(token, saleId) : null,
    token && purchase.contract
      ? customerRpc<{ body: string }>("customer_contract", { p_token: token, p_sale_id: saleId })
      : Promise.resolve(purchase.contract?.body ? { body: purchase.contract.body } : null),
  ]);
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
  const proofPending = proofPendingSales(overview).has(purchase.sale_id);
  const paymentUpdatePending = paymentUpdatePendingSales(overview).has(purchase.sale_id);
  const paymentsPaused = proofPending || paymentUpdatePending;
  const received = recentPayments(overview).filter((item) => item.saleId === purchase.sale_id);
  const justPaid = new Set(received.map((item) => item.label));
  const receipt = (query: string) => `/api/cliente/documento?tipo=recibo&compra=${purchase.sale_id}&${query}`;
  const lateRates = { fee_bps: overview.late_fee_bps, interest_bps: overview.late_interest_monthly_bps };
  // Several overdue installments can be paid with one Pix (total computed by the database when it is generated).
  const overdue = purchase.status === "active" ? purchase.installments.filter((item) => item.status !== "paid" && item.status !== "cancelled" && !item.renegotiated && item.due_on < overview.today) : [];

  const contractPending = purchase.contract?.status === "pending";
  // Right after the acceptance (?aceito=1) the success screen carries the entry Pix, so the entry card is not repeated below.
  const justAccepted = accepted === "1" && purchase.contract?.status === "accepted";
  const entryReceivedByStore = purchase.entry_cents > 0 && purchase.entry_status === "pending" && purchase.entry_charge_method === "store_pix";
  const entryPending = purchase.entry_cents > 0 && purchase.entry_status === "pending" && !entryReceivedByStore;
  const firstOpen = open.find((item) => item.label !== "Entrada");
  const dueDates = purchase.installments.map((item) => item.due_on).sort();
  const facts: ContractFacts = {
    saleCents: purchase.sale_amount_cents, entryCents: purchase.entry_cents, count: purchase.installment_count, totalInstallmentsCents: purchase.total_installments_cents,
    installmentCents: Math.max(0, ...purchase.installments.map((item) => item.amount_cents)),
    firstDue: dueDates[0] ?? null, lastDue: dueDates.at(-1) ?? null, frequency: isPaymentFrequency(purchase.frequency) ? PAYMENT_FREQUENCY_LABELS[purchase.frequency] : null,
    feeBps: overview.late_fee_bps, interestBps: overview.late_interest_monthly_bps,
  };
  const pushKey = vapidPublicKey();
  const payable = justAccepted && entryPending ? open.filter((item) => item.label !== "Entrada") : open;
  const contractBlock = purchase.contract && <details className="capp-card capp-fold" id="contrato" open={purchase.contract.status === "pending"}>
        <summary><FileSignature size={18} aria-hidden /><span>{contractPending ? "Ler e aceitar contrato" : "Ver contrato"}</span>{purchase.contract.status === "accepted" && <span className="capp-pill is-good">Aceito</span>}<ChevronRight size={17} aria-hidden /></summary><div className="capp-fold-body">
        {purchase.contract.status === "accepted"
          ? purchase.contract.accepted_at && <p className="capp-muted"><CheckCircle2 size={14} className="inline" aria-hidden /> Você aceitou em {dayLong(localDay(purchase.contract.accepted_at))}.</p>
          : contractPending && <p className="capp-muted">Confira o valor e as condições. Depois de ler o contrato completo, confirme o aceite para liberar os pagamentos.</p>}
        {!contractText?.body && <><p className="capp-muted" role="status">Não foi possível carregar o contrato.</p><ReloadButton /></>}
        {contractText?.body && <>
        <ContractBrief facts={facts} accepted={purchase.contract.status === "accepted"} />
        <ContractDocument body={contractText.body} pdfHref={`/api/cliente/contrato/${purchase.sale_id}`} accepted={purchase.contract.status === "accepted"} />
        <ListenContract text={contractText.body} />
        {contractPending && <AppContractAccept saleId={purchase.sale_id} sha256={purchase.contract.sha256} defaultName={overview.name ?? ""} />}
        </>}
      </div></details>;

  const pendingCards = payable.map((item, index) => <PayCard key={item.key} title={item.label} subtitle={index === 0 ? "Próximo pagamento" : undefined}
        due_on={item.due_on} amount_cents={item.amount_cents} state={item.late ? "late" : "open"} highlight={index === 0}
        today={overview.today} lateDays={item.late ? daysLate(item.due_on, overview.today) : undefined}
        boleto_url={item.boleto_url} digitable_line={item.digitable_line} has_boleto_charge={item.has_boleto_charge} pix={item.pix}
        pixFor={item.number !== undefined ? { saleId, number: item.number } : item.agreementNumber !== undefined ? { saleId, number: item.agreementNumber, agreement: true } : undefined}
        saleId={saleId} proofPending={proofPending} paymentUpdatePending={paymentUpdatePending}
        lateCharges={item.late && item.original_cents !== undefined && item.amount_cents > item.original_cents ? { original_cents: item.original_cents, ...lateRates } : undefined} />);

  return <>
    <Link href="/cliente/compras" className="capp-back"><ArrowLeft size={16} aria-hidden /> Voltar às compras</Link>
    <section className="capp-summary">
      <p className="capp-summary-store"><Store size={14} /> {purchase.store}</p>
      <h1>{purchase.product}</h1>
      <p className="capp-muted">Protocolo {purchase.protocol} · {dayLong(localDay(purchase.created_at))}</p>
      <span className={`capp-pill ${purchase.status === "cancelled" ? "" : open.some((item) => item.late) ? "is-bad" : "is-good"}`}>{purchase.status === "cancelled" ? "Compra cancelada" : openCents > 0 ? agreementCurrent ? "Acordo em andamento" : "Compra em andamento" : "Compra quitada"}</span>
      <div className="capp-purchase-balance"><span>Saldo em aberto hoje</span><strong className="sensitive-value">{money(openCents)}</strong></div>
      {currentInstallments.length > 0 && currentInstallments.length <= 24
        ? <Carne statuses={currentInstallments.map((item) => item.status)} text={`${paid.length} de ${currentInstallments.length} ${agreementCurrent ? "pagamentos do acordo pagos" : "parcelas pagas"}`} />
        : <Progress large value={paid.length} max={currentInstallments.length} text={`${paid.length} de ${currentInstallments.length} ${agreementCurrent ? "pagamentos do acordo pagos" : "parcelas pagas"}`} />}
      <p className="capp-muted">{paid.length} de {currentInstallments.length} {agreementCurrent ? "pagamentos do acordo pagos" : "parcelas pagas"}{agreementCurrent && purchase.agreement?.installments.some((item) => item.is_entry) ? ", incluindo a entrada do acordo" : ""}.</p>
      <Link href={`/cliente/pos-venda?compra=${purchase.sale_id}`} className="capp-back-link action-control">Acompanhar entrega, troca ou devolução</Link>
    </section>
    {received.length > 0 && <p className="capp-toast is-good" role="status"><CheckCircle2 size={16} className="inline" aria-hidden /> Pagamento recebido: {received.map((item) => item.label).join(", ")}. Obrigado!</p>}
    {purchase.status === "cancelled" && <p className="form-error" role="alert">Esta compra foi cancelada. Não pague os boletos dela.</p>}
    {entryReceivedByStore && <p className="capp-toast is-info" role="status">Entrada de {money(purchase.entry_cents)} recebida pela loja. Não pague novamente; o repasse à CredMaisPay está pendente.</p>}

    {justAccepted && <AcceptSuccess entry={entryPending && !paymentsPaused ? { cents: purchase.entry_cents, pix: purchase.entry_pix } : null}
      firstDue={firstOpen ? { dueOn: firstOpen.due_on, cents: firstOpen.amount_cents } : null}
      carneHref="#parcelas" calendarHref="/api/cliente/calendario" poll
      reminders={<>{pushKey && token && <div className="capp-list"><PushToggle area="customer" publicKey={pushKey} /></div>}<a className="acc-btn" href="/cliente/seguranca#lembretes">Escolher quantos dias antes avisar</a></>} />}

    {contractPending && contractBlock}
    {!contractAllowsPayments && openCents > 0 && <p className="capp-toast is-info" role="status">{contractPending ? "Aceite o contrato acima para liberar os pagamentos desta compra." : "O contrato desta compra ainda não está disponível para pagamento. Fale com a loja antes de pagar."}</p>}

    {pendingCards.length > 0 && <section id="parcelas" className="capp-section" aria-label="Pagamentos pendentes da compra">
      <div className="capp-section-head"><h2>{agreementCurrent ? "Pagamentos do acordo e da compra" : "Pagamentos pendentes"}</h2></div>
      {pendingCards[0]}
    </section>}

    {!contractPending && contractBlock}

    {pendingCards.length > 1 && <details className="capp-card capp-fold">
      <summary>Outros pagamentos em aberto ({pendingCards.length - 1}) <ChevronRight size={17} aria-hidden /></summary>
      <div className="capp-fold-body">{pendingCards.slice(1)}</div>
    </details>}

    {payoff && !paymentsPaused && <section className="capp-card capp-payoff" id="quitacao">
      <div className="capp-card-head"><h2>Quitar hoje</h2></div>
      <p className="capp-big"><span className="sensitive-value">{money(payoff.amount_cents)}</span></p>
      <p className="capp-muted"><SensitiveText>{payoff.discount_cents > 0
        ? `Quitar hoje por ${money(payoff.amount_cents)} (desconto de ${money(payoff.discount_cents)} sobre ${money(payoff.original_cents)}). As parcelas que ainda vão vencer saem sem o acréscimo.`
        : `Soma das parcelas em aberto, com multa e juros das atrasadas.`}</SensitiveText></p>
      <details className="capp-details"><summary className="disclosure-button">Ver o cálculo por parcela</summary>
        <ul className="capp-bullets">{payoff.items.map((item) => <li key={item.installment_id}>
          Parcela {item.installment_number} · vence {dayShort(item.due_on)}: <span className="sensitive-value">{money(item.amount_cents)}</span>
          {item.late_charges_cents > 0 && <> + <span className="sensitive-value">{money(item.late_charges_cents)}</span> de multa e juros</>}
          {item.discount_cents > 0 && <> − <span className="sensitive-value">{money(item.discount_cents)}</span> de acréscimo</>} = <strong className="sensitive-value">{money(item.pay_cents)}</strong>
        </li>)}</ul>
      </details>
      {getBankConfig()
        ? <><InstallmentPix saleId={purchase.sale_id} primary label="Gerar Pix da quitação" /><p className="capp-pay-hint">O valor vale para hoje. Quando o Pix for pago, a baixa de todas as parcelas é automática.</p></>
        : <Link className="capp-button is-secondary" href={`/cliente/atendimento?assunto=renegociacao&compra=${purchase.sale_id}`}>Pedir a quitação no Atendimento</Link>}
    </section>}

    {contractAllowsPayments && <AgreementOffers token={token} saleId={purchase.sale_id} result={offerResult} />}

      {contractAllowsPayments && token && overdue.length >= 2 && !paymentsPaused && getBankConfig() && <section className="capp-card" id="vencidas-juntas">
      <div className="capp-card-head"><h2>Pagar vencidas juntas</h2></div>
      <p className="capp-muted">Um só Pix para as parcelas em atraso que você escolher.</p>
      <BundlePix saleId={purchase.sale_id} items={overdue.map((item) => ({ number: item.number, label: `Parcela ${item.number} de ${purchase.installment_count}`, detail: `Venceu ${dayShort(item.due_on)} · ${money(item.updated_cents ?? item.amount_cents)} hoje` }))} />
    </section>}

    {originalHistory.length > 0 && <details className="capp-card capp-fold">
      <summary>Histórico das parcelas originais <ChevronRight size={17} aria-hidden /></summary><div className="capp-fold-body">
      {originalHistory.map((item) => {
        const state = item.status === "paid" ? "paid" : purchase.status !== "cancelled" && item.renegotiated ? "agreement" : "cancelled";
        return <PayCard key={item.number} title={`Parcela ${item.number} de ${purchase.installment_count}`} due_on={item.due_on}
          amount_cents={item.status === "paid" ? item.paid_amount_cents ?? item.amount_cents : item.amount_cents}
          justPaid={item.status === "paid" && justPaid.has(`Parcela ${item.number}/${purchase.installment_count}`)} receiptHref={item.status === "paid" ? receipt(`parcela=${item.number}`) : undefined}
          state={state} paidText={item.paid_at ? `Paga em ${dayLong(localDay(item.paid_at))}` : "Paga"} />;
      })}
    </div></details>}

    {purchase.agreement && <details className="capp-card capp-fold">
      <summary>Histórico do acordo <ChevronRight size={17} aria-hidden /></summary><div className="capp-fold-body"><p className="capp-muted">Total do acordo: <span className="sensitive-value">{money(purchase.agreement.total_cents)}</span></p>
      {agreementHistory.length === 0 && <p className="capp-muted">Os pagamentos registrados do acordo aparecerão aqui.</p>}
      {agreementHistory.map((item) => {
        const label = item.is_entry ? "Entrada do acordo" : `Acordo ${item.number}`;
        return <PayCard key={item.number} title={item.is_entry ? "Entrada do acordo" : `Parcela ${item.number} do acordo`} due_on={item.due_on} amount_cents={item.status === "paid" ? item.paid_amount_cents ?? item.amount_cents : item.amount_cents}
          justPaid={item.status === "paid" && justPaid.has(label)} receiptHref={item.status === "paid" ? receipt(`acordo=${item.number}`) : undefined}
          state={item.status === "paid" ? "paid" : "cancelled"} paidText={item.paid_at ? `Paga em ${dayLong(localDay(item.paid_at))}` : "Paga"} />;
      })}
    </div></details>}

    <details className="capp-card capp-fold"><summary>Condições originais da compra <ChevronRight size={17} aria-hidden /></summary><div className="capp-fold-body">
      <div className="capp-grid">
        <div><span>Valor da compra</span><strong className="sensitive-value">{money(purchase.sale_amount_cents)}</strong></div>
        <div><span>Entrada</span><strong>{purchase.entry_cents > 0 ? <span className="sensitive-value">{money(purchase.entry_cents)}</span> : "Sem entrada"}</strong></div>
        <div><span>Parcelamento</span><strong>{purchase.installment_count}x de <span className="sensitive-value">{money(Math.round(purchase.total_installments_cents / Math.max(1, purchase.installment_count)))}</span></strong></div>
        <div><span>Total parcelado</span><strong className="sensitive-value">{money(purchase.total_installments_cents)}</strong></div>
        <div><span>Frequência</span><strong>{isPaymentFrequency(purchase.frequency) ? PAYMENT_FREQUENCY_LABELS[purchase.frequency] : purchase.frequency}</strong></div>
        {purchase.addon_rate_bps !== undefined && <div><span>Taxa aplicada</span><strong>{purchase.addon_rate_bps > 0 ? `${percent(purchase.addon_rate_bps)} ${PERIOD[purchase.frequency] ?? "por parcela"}` : "Sem acréscimo"}</strong></div>}
      </div>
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
        <Stars name="service_stars" legend="Atendimento da CredMaisPay" required />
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
            <p className="capp-muted">Se você não fez esta compra, avise a CredMaisPay. Vamos analisar e falar com você. Não compartilhe códigos com ninguém.</p>
            <label htmlFor="unrecognized-message">O que aconteceu?</label>
            <textarea id="unrecognized-message" name="message" rows={3} required minLength={3} maxLength={2000} placeholder="Ex.: não comprei nada nessa loja." />
            <button className="capp-button is-secondary" type="submit">Confirmar: não reconheço esta compra</button>
          </form>
        </ModalAction>}
    </section>
    <Link href={`/cliente/atendimento?assunto=duvida&compra=${purchase.sale_id}#novo`} className="capp-row"><span className="capp-row-icon"><Headset size={18} aria-hidden /></span><span className="capp-row-main"><strong>Falar sobre esta compra</strong><small>Envie uma mensagem pelo Atendimento.</small></span><ChevronRight size={18} aria-hidden /></Link>
  </>;
}
