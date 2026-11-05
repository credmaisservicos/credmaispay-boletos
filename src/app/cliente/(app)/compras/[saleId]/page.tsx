import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CheckCircle2, ChevronRight, Download, FileSignature, Headset, Store } from "lucide-react";
import { customerRpc, customerToken, proofPendingSales, recentPayments, requireCustomerOverview } from "@/lib/customer/session";
import { PAYMENT_FREQUENCY_LABELS, isPaymentFrequency } from "@/lib/billing/payment-terms";
import { Progress, Stars } from "../../progress";
import { AppContractAccept } from "../../contract-accept";
import { dayLong, dayShort, daysLate, localDay, money } from "../../format";
import { InstallmentPix } from "../../installment-pix";
import { getBankConfig } from "@/lib/bank/credmaispay";
import { loadSalePayoff } from "@/lib/bank/payoff-charge";
import { PayCard } from "../../pay-card";
import { BundlePix } from "../../bundle-pix";
import { AgreementOffers } from "../../agreement-offers";
import { ListenContract } from "../../listen-contract";
import { ratePurchase } from "@/app/actions/wave2";
import { reportUnrecognizedPurchase } from "../../atendimento/actions";

const PERIOD: Record<string, string> = { monthly: "ao mês", weekly: "por semana", fortnightly: "por quinzena" };
const percent = (bps: number) => `${(bps / 100).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%`;
const addMonths = (day: string, months: number) => { const date = new Date(`${day}T12:00:00Z`); date.setUTCMonth(date.getUTCMonth() + months); return date.toISOString().slice(0, 10); };

/** One purchase: summary, entry, installments (pay any of them), agreement and contract. */
export default async function CustomerPurchasePage({ params, searchParams }: { params: Promise<{ saleId: string }>; searchParams: Promise<{ avaliacao?: string; naoreconheco?: string; oferta?: string }> }) {
  const { saleId } = await params;
  const { avaliacao: rated, naoreconheco: unrecognized, oferta: offerResult } = await searchParams;
  const overview = await requireCustomerOverview();
  const purchase = overview.purchases.find((item) => item.sale_id === saleId);
  if (!purchase) notFound();
  const paid = purchase.installments.filter((item) => item.status === "paid");
  const open = purchase.installments.filter((item) => item.status !== "paid" && item.status !== "cancelled" && !item.renegotiated);
  const openCents = open.reduce((sum, item) => sum + Number(item.updated_cents ?? item.amount_cents), 0);
  const token = await customerToken();
  // Demo mode has no token: the payoff card is hidden there.
  const [extras, payoff, contractText] = await Promise.all([
    customerRpc<{ store_address: string | null; store_phone: string | null; delivered_on: string | null; scheduled_on: string | null; warranty_months: number | null; product_serial: string | null; entry_paid_at: string | null; contract_accepted_at: string | null }>("customer_purchase_extras", { p_token: token!, p_sale_id: saleId }),
    token && purchase.status === "active" ? loadSalePayoff(token, saleId) : null,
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
  const entryPending = purchase.entry_cents > 0 && !["paid", "not_required"].includes(purchase.entry_status);
  const proofPending = proofPendingSales(overview).has(purchase.sale_id);
  const received = recentPayments(overview).filter((item) => item.saleId === purchase.sale_id);
  const justPaid = new Set(received.map((item) => item.label));
  const receipt = (query: string) => `/api/cliente/documento?tipo=recibo&compra=${purchase.sale_id}&${query}`;
  const lateRates = { fee_bps: overview.late_fee_bps, interest_bps: overview.late_interest_monthly_bps };
  // Several overdue installments can be paid with one Pix (total computed by the database when it is generated).
  const overdue = purchase.status === "active" ? open.filter((item) => item.due_on < overview.today) : [];

  return <>
    <Link href="/cliente/compras" className="capp-back"><ArrowLeft size={16} /> Minhas compras</Link>
    <section className="capp-summary">
      <p className="capp-summary-store"><Store size={14} /> {purchase.store}</p>
      <h1>{purchase.product}</h1>
      <p className="capp-muted">Protocolo {purchase.protocol} · {dayLong(localDay(purchase.created_at))}</p>
      <Progress large value={paid.length} max={purchase.installment_count} text={`${paid.length} de ${purchase.installment_count} parcelas pagas`} />
      <p className="capp-split"><span>{paid.length} de {purchase.installment_count} parcelas pagas</span><strong>{money(openCents)} em aberto</strong></p>
      <div className="capp-grid">
        <div><span>Valor da compra</span><strong>{money(purchase.sale_amount_cents)}</strong></div>
        <div><span>Entrada</span><strong>{purchase.entry_cents > 0 ? money(purchase.entry_cents) : "Sem entrada"}</strong></div>
        <div><span>Parcelamento</span><strong>{purchase.installment_count}x de {money(Math.round(purchase.total_installments_cents / Math.max(1, purchase.installment_count)))}</strong></div>
        <div><span>Total parcelado</span><strong>{money(purchase.total_installments_cents)}</strong></div>
        <div><span>Frequência</span><strong>{isPaymentFrequency(purchase.frequency) ? PAYMENT_FREQUENCY_LABELS[purchase.frequency] : purchase.frequency}</strong></div>
        {purchase.addon_rate_bps !== undefined && <div><span>Taxa aplicada</span><strong>{purchase.addon_rate_bps > 0 ? `${percent(purchase.addon_rate_bps)} ${PERIOD[purchase.frequency] ?? "por parcela"}` : "Sem acréscimo"}</strong></div>}
      </div>
    </section>
    {extras && <section className="capp-card">
      <div className="capp-card-head"><h2>Produto e loja</h2></div>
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
    </section>}
    <section className="capp-card">
      <div className="capp-card-head"><h2>Linha do tempo</h2></div>
      <ol className="capp-timeline">{timeline.map((event, index) => <li key={index}><span>{dayLong(event.at)}</span>{event.text}</li>)}</ol>
    </section>
    {received.length > 0 && <p className="capp-toast is-good" role="status"><CheckCircle2 size={16} className="inline" aria-hidden /> Pagamento recebido: {received.map((item) => item.label).join(", ")}. Obrigado!</p>}
    {purchase.status === "cancelled" && <p className="form-error" role="alert">Esta compra foi cancelada. Não pague os boletos dela.</p>}

    {purchase.contract?.status === "pending" && <a href="#contrato" className="capp-alert is-info"><FileSignature size={20} /><span><strong>Aceite o contrato desta compra</strong><small>Leva menos de um minuto.</small></span><ChevronRight size={18} /></a>}

    {entryPending && <PayCard title="Entrada" subtitle={purchase.product} due_on={localDay(purchase.created_at)} amount_cents={purchase.entry_cents} state="open" pix={purchase.entry_pix} saleId={purchase.sale_id} proofPending={proofPending} />}

    {payoff && <section className="capp-card capp-payoff" id="quitacao">
      <div className="capp-card-head"><h2>Quitar hoje</h2></div>
      <p className="capp-big">{money(payoff.amount_cents)}</p>
      <p className="capp-muted">{payoff.discount_cents > 0
        ? `Quitar hoje por ${money(payoff.amount_cents)} (desconto de ${money(payoff.discount_cents)} sobre ${money(payoff.original_cents)}). As parcelas que ainda vão vencer saem sem o acréscimo.`
        : `Soma das parcelas em aberto, com multa e juros das atrasadas.`}</p>
      <details className="capp-details"><summary>Ver o cálculo por parcela</summary>
        <ul className="capp-bullets">{payoff.items.map((item) => <li key={item.installment_id}>
          Parcela {item.installment_number} · vence {dayShort(item.due_on)}: {money(item.amount_cents)}
          {item.late_charges_cents > 0 && ` + ${money(item.late_charges_cents)} de multa e juros`}
          {item.discount_cents > 0 && ` − ${money(item.discount_cents)} de acréscimo`} = <strong>{money(item.pay_cents)}</strong>
        </li>)}</ul>
      </details>
      {getBankConfig()
        ? <><InstallmentPix saleId={purchase.sale_id} primary label="Gerar Pix da quitação" /><p className="capp-pay-hint">O valor vale para hoje. Quando o Pix for pago, a baixa de todas as parcelas é automática.</p></>
        : <Link className="capp-button is-secondary" href={`/cliente/atendimento?assunto=renegociacao&compra=${purchase.sale_id}`}>Pedir a quitação no Atendimento</Link>}
    </section>}

    <AgreementOffers token={token} saleId={purchase.sale_id} result={offerResult} />

    {token && overdue.length >= 2 && getBankConfig() && <section className="capp-card" id="vencidas-juntas">
      <div className="capp-card-head"><h2>Pagar vencidas juntas</h2></div>
      <p className="capp-muted">Um só Pix para as parcelas em atraso que você escolher.</p>
      <BundlePix saleId={purchase.sale_id} items={overdue.map((item) => ({ number: item.number, label: `Parcela ${item.number} de ${purchase.installment_count}`, detail: `Venceu ${dayShort(item.due_on)} · ${money(item.updated_cents ?? item.amount_cents)} hoje` }))} />
    </section>}

    <section className="capp-section">
      <div className="capp-section-head"><h2>Parcelas</h2><span className="capp-muted">pague qualquer uma, quando quiser</span></div>
      {purchase.installments.map((item) => {
        const late = item.status !== "paid" && item.status !== "cancelled" && !item.renegotiated && item.due_on < overview.today;
        const state = item.status === "paid" ? "paid" : item.renegotiated ? "agreement" : item.status === "cancelled" ? "cancelled" : late ? "late" : "open";
        return <PayCard key={item.number} title={`Parcela ${item.number} de ${purchase.installment_count}`} due_on={item.due_on}
          amount_cents={late && item.updated_cents ? item.updated_cents : item.status === "paid" && item.paid_amount_cents ? item.paid_amount_cents : item.amount_cents}
          lateCharges={late && item.updated_cents ? { original_cents: item.amount_cents, ...lateRates } : undefined} proofPending={proofPending}
          justPaid={item.status === "paid" && justPaid.has(`Parcela ${item.number}/${purchase.installment_count}`)} receiptHref={item.status === "paid" ? receipt(`parcela=${item.number}`) : undefined}
          state={state} today={overview.today} lateDays={late ? daysLate(item.due_on, overview.today) : undefined} boleto_url={item.boleto_url} digitable_line={item.digitable_line}
          paidText={item.paid_at ? `Paga em ${dayLong(localDay(item.paid_at))}` : "Paga"} pixFor={purchase.status === "active" ? { saleId: purchase.sale_id, number: item.number } : undefined} saleId={purchase.sale_id} />;
      })}
    </section>

    {purchase.agreement && <section className="capp-section">
      <div className="capp-section-head"><h2>Acordo</h2><span className="capp-muted">total {money(purchase.agreement.total_cents)}</span></div>
      {purchase.agreement.installments.map((item) => {
        const late = item.status === "open" && item.due_on < overview.today;
        const label = item.is_entry ? "Entrada do acordo" : `Acordo ${item.number}`;
        return <PayCard key={item.number} title={item.is_entry ? "Entrada do acordo" : `Parcela ${item.number} do acordo`} due_on={item.due_on} amount_cents={late && item.updated_cents ? item.updated_cents : item.status === "paid" && item.paid_amount_cents ? item.paid_amount_cents : item.amount_cents}
          lateCharges={late && item.updated_cents ? { original_cents: item.amount_cents, ...lateRates } : undefined} today={overview.today} saleId={purchase.sale_id} proofPending={proofPending}
          pixFor={item.status === "open" && purchase.agreement?.status === "active" ? { saleId: purchase.sale_id, number: item.number, agreement: true } : undefined}
          justPaid={item.status === "paid" && justPaid.has(label)} receiptHref={item.status === "paid" ? receipt(`acordo=${item.number}`) : undefined}
          state={item.status === "paid" ? "paid" : item.status === "open" ? (late ? "late" : "open") : "cancelled"} lateDays={late ? daysLate(item.due_on, overview.today) : undefined}
          boleto_url={item.boleto_url} digitable_line={item.digitable_line} paidText={item.paid_at ? `Paga em ${dayLong(localDay(item.paid_at))}` : "Paga"} />;
      })}
    </section>}

    {purchase.contract && <section className="capp-card" id="contrato">
      <div className="capp-card-head"><FileSignature size={18} /><h2>Contrato</h2>{purchase.contract.status === "accepted" && <span className="capp-pill is-good">Aceito</span>}</div>
      {purchase.contract.status === "accepted"
        ? <p className="capp-muted"><CheckCircle2 size={14} className="inline" /> Você aceitou em {dayLong(localDay(purchase.contract.accepted_at!))}.</p>
        : <p className="capp-muted">Leia com calma e confirme o aceite. Ele formaliza a compra no crediário.</p>}
      {!contractText?.body && <p className="capp-muted" role="status">Não foi possível carregar o contrato agora. Atualize a página para tentar novamente.</p>}
      {contractText?.body && <>
      <div className="capp-contract-summary">
        <p><strong>Resumo em linguagem simples</strong></p>
        <ul className="capp-bullets">
          <li>Você comprou {purchase.product} na {purchase.store} por {money(purchase.sale_amount_cents)}{purchase.entry_cents > 0 ? `, com entrada de ${money(purchase.entry_cents)}` : ""}.</li>
          <li>O restante foi dividido em {purchase.installment_count} parcelas, somando {money(purchase.total_installments_cents)}.</li>
          <li>O acréscimo total é de {money(Math.max(0, purchase.total_installments_cents - (purchase.sale_amount_cents - purchase.entry_cents)))}. O contrato mostra a taxa mensal e o CET (custo efetivo total, que soma tudo o que você paga a mais).</li>
          <li>Se atrasar, há multa e juros de mora previstos no contrato. Você pode pagar adiantado a qualquer momento.</li>
          <li>Os boletos são da CredMaisPay, que administra o crediário. Dúvidas: Atendimento.</li>
        </ul>
      </div>
      {purchase.contract.status === "pending" && <AppContractAccept saleId={purchase.sale_id} sha256={purchase.contract.sha256} />}
      <details className="capp-details"><summary>Ler o contrato completo</summary><div className="capp-contract">{contractText.body}</div></details>
      <ListenContract text={contractText.body} />
      <a className="capp-button is-secondary" href={`/api/cliente/contrato/${purchase.sale_id}`}><Download size={16} /> Baixar contrato em PDF</a>
      </>}
    </section>}

    {purchase.status !== "cancelled" && <section className="capp-card">
      <div className="capp-card-head"><h2>Avalie esta compra</h2></div>
      {rated === "1" ? <p className="capp-toast is-good" role="status">Obrigado pela avaliação!</p> : <form action={ratePurchase} className="capp-form">
        <input type="hidden" name="sale_id" value={purchase.sale_id} />
        <Stars name="store_stars" legend="Atendimento da loja" required />
        <Stars name="service_stars" legend="Atendimento da CredMaisPay" required />
        <label htmlFor="rate-comment">Comentário (opcional)</label><textarea id="rate-comment" name="comment" rows={2} maxLength={1000} />
        <button className="capp-button is-secondary" type="submit">Enviar avaliação</button>
      </form>}
    </section>}
    <section id="nao-reconheco">
      {unrecognized === "ok"
        ? <p className="capp-toast is-good" role="status">Recebemos o seu aviso. Vamos analisar e falar com você. Não compartilhe códigos com ninguém.</p>
        : <details className="capp-faq" open={Boolean(unrecognized)}><summary>Não reconheço esta compra</summary>
          {unrecognized && <p className="capp-toast is-bad" role="alert">{unrecognized === "too_many" ? "Muitos pedidos hoje. Aguarde o nosso contato." : "Explique em poucas palavras (mínimo 3 letras)."}</p>}
          <form action={reportUnrecognizedPurchase} className="capp-form">
            <input type="hidden" name="sale_id" value={purchase.sale_id} />
            <p className="capp-muted">Se você não fez esta compra, avise a CredMaisPay. Vamos analisar e falar com você. Não compartilhe códigos com ninguém.</p>
            <label htmlFor="unrecognized-message">O que aconteceu?</label>
            <textarea id="unrecognized-message" name="message" rows={3} required minLength={3} maxLength={2000} placeholder="Ex.: não comprei nada nessa loja." />
            <button className="capp-button is-secondary" type="submit">Confirmar: não reconheço esta compra</button>
          </form>
        </details>}
    </section>
    <Link href={`/cliente/atendimento?compra=${purchase.sale_id}`} className="capp-row"><span className="capp-row-icon"><Headset size={18} /></span><span className="capp-row-main"><strong>Precisa de ajuda com esta compra?</strong><small>Renegociar, segunda via ou tirar uma dúvida</small></span><ChevronRight size={18} /></Link>
  </>;
}
