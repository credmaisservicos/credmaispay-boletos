import { IntentLink as Link } from "@/components/intent-link";
import NextLink from "next/link";
import { Suspense } from "react";
import { AlertTriangle, ArrowUpRight, CheckCircle2, ChevronRight, FileSignature, Headset, ReceiptText, RefreshCcw, ShoppingBag, Wallet } from "lucide-react";
import { customerPaymentsAllowed, customerToken, requireCustomerOverview, openItems, paymentUpdatePendingSales, proofPendingSales, purchaseOutstandingCents, recentPayments } from "@/lib/customer/session";
import { customerMonthSummary, customerPaymentProofs, customerPayments, paymentHref } from "@/lib/customer/payments";
import { getBankConfig } from "@/lib/bank/asaas";
import { customerBoletoPix } from "@/lib/bank/boleto-pix";
import { CopyButton } from "@/components/copy-button";
import { InstallmentPix } from "../installment-pix";
import { Carne, Progress } from "../progress";
import { Proposals } from "../proposals";
import { AgreementOffers } from "../agreement-offers";
import { dayLong, localDay, money } from "../format";
import { HomeExtras } from "./home-extras";
import { paymentListHref, requestThreadHref, supportHref } from "../navigation.mjs";
import { homePaymentFocus, paymentAction } from "../payment-state";
import { OrbynCard, OrbynCardContent, OrbynCardDescription, OrbynCardFooter, OrbynCardHeader, OrbynPageHeader } from "@/components/orbyn/primitives";
import "./customer-dashboard.css";

export default async function CustomerHomePage({ searchParams }: { searchParams: Promise<{ acordo?: string; oferta?: string }> }) {
  const [overview, token, { acordo: answered, oferta: offerResult }] = await Promise.all([
    requireCustomerOverview(), customerToken(), searchParams,
  ]);
  if (overview.registration) {
    const { store, slug, active } = overview.registration;
    return <div className="customer-dashboard">
      <OrbynPageHeader title={`Olá, ${overview.name.split(/\s+/)[0]}.`} description={`Seu cadastro está vinculado à ${store}.`} />
      <OrbynCard className="oc-registration" aria-labelledby="customer-registration-next">
        <OrbynCardContent className="capp-home-hero is-clear">
        <ShoppingBag size={28} aria-hidden />
        <h2 id="customer-registration-next">Seu app está pronto</h2>
        <p className="capp-home-hero-detail">Você ainda está sem compras neste cadastro. Consulte a loja para conhecer as condições de crédito.</p>
        {active && <NextLink href={`/ficha/${encodeURIComponent(slug)}`} className="capp-home-hero-cta">Preencher ficha de crédito <ChevronRight size={17} aria-hidden /></NextLink>}
        </OrbynCardContent>
      </OrbynCard>
    </div>;
  }
  const consultedAt = new Date();
  const consultedLabel = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" }).format(consultedAt);
  const items = openItems(overview);
  const late = items.filter((item) => item.late);
  const proofPending = proofPendingSales(overview);
  const updating = paymentUpdatePendingSales(overview);
  const bankConfig = getBankConfig();
  const pixEnabled = Boolean(bankConfig);
  const actionFor = (item: (typeof items)[number]) => paymentAction(item, proofPending, updating, pixEnabled);
  const available = items.filter((item) => actionFor(item) === "ready");
  const paymentFocus = homePaymentFocus(items, proofPending, updating, pixEnabled);
  const featured = paymentFocus?.kind === "ready" ? paymentFocus.item : undefined;
  const paused = paymentFocus?.kind === "review" || paymentFocus?.kind === "updating" ? paymentFocus : undefined;
  const unavailable = paymentFocus?.kind === "awaiting" ? paymentFocus.item : undefined;
  const month = customerMonthSummary(overview, items);
  const pendingContract = overview.purchases.find((purchase) => purchase.status === "active" && purchase.contract?.status === "pending");
  const boletoUrl = featured?.boleto_url?.startsWith("https://") ? featured.boleto_url : null;
  const boletoLine = featured?.digitable_line;
  const hasBoleto = Boolean(boletoUrl || boletoLine || featured?.has_boleto_charge);
  const featuredNumber = featured?.number ?? featured?.agreementNumber;
  const canReadPix = Boolean(featured && !pendingContract && featured.pix === undefined && featuredNumber !== undefined && token && bankConfig);
  const boletoPix = featured && featuredNumber !== undefined && token && bankConfig && canReadPix && hasBoleto
    ? await customerBoletoPix(token, featured.purchase.sale_id, featuredNumber, featured.agreementNumber !== undefined, bankConfig.environment) : null;
  const showPix = canReadPix && (!hasBoleto || Boolean(boletoPix));
  const blockedPurchase = overview.purchases.find((purchase) => purchaseOutstandingCents(purchase) > 0 && !customerPaymentsAllowed(purchase));
  const requests = overview.requests.filter((request) => request.status === "open" || request.status === "answered")
    .sort((a, b) => (b.responded_at ?? b.created_at).localeCompare(a.responded_at ?? a.created_at));
  const otherLateCount = late.length - (featured?.late && !pendingContract ? 1 : 0);
  const needsAttention = otherLateCount > 0 || requests.length > 0;
  const received = recentPayments(overview);
  const [lastPayment] = customerPayments(overview);
  const lastPaymentDay = lastPayment?.at ? localDay(lastPayment.at) : null;
  const proofs = customerPaymentProofs(overview).filter((proof) => proof.status === "open");
  const focusProof = paused?.kind === "review" ? proofs.find((proof) => proof.saleId === paused.item.purchase.sale_id) : undefined;
  const openProof = proofs.find((proof) => pendingContract || proof.key !== focusProof?.key);
  const payablePurchases = new Map(available.map((item) => [item.purchase.sale_id, item.purchase]));
  const proofPurchase = payablePurchases.size === 1 ? payablePurchases.values().next().value : undefined;
  const purchases = [...overview.purchases].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 3);

  // Dates are calendar days in Brazil; noon UTC keeps the day stable.
  const noon = (day: string) => new Date(`${day}T12:00:00Z`);
  const longDay = (day: string) => new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "long", timeZone: "UTC" }).format(noon(day));
  const featuredAgreement = featured && ["active", "completed"].includes(featured.purchase.agreement?.status ?? "");
  const featuredPlan = !featured ? [] : featuredAgreement ? featured.purchase.agreement!.installments : featured.purchase.installments;
  const featuredPaid = featuredPlan.filter((item) => item.status === "paid").length;
  const featuredLeft = featured ? items.filter((item) => item.purchase.sale_id === featured.purchase.sale_id).reduce((sum, item) => sum + Number(item.amount_cents), 0) : 0;
  const featuredProgress = `${featuredPaid} de ${featuredPlan.length} ${featuredAgreement ? "pagamentos do acordo pagos" : "parcelas pagas"}`;

  return <div className="customer-dashboard">
    <OrbynPageHeader className="customer-dashboard-heading" eyebrow="Visão geral" title={`Olá, ${overview.name?.trim().split(/\s+/)[0] || "cliente"}.`} description="Acompanhe suas compras, pagamentos e próximos passos.">
      <p className="customer-dashboard-updated">Consultado em <time dateTime={consultedAt.toISOString()}>{consultedLabel}</time></p>
    </OrbynPageHeader>

    {received.length > 0 && <p className="capp-toast is-good customer-dashboard-feedback" role="status"><CheckCircle2 size={18} aria-hidden /><span>Pagamento recebido: {received.map((item) => item.label).join(", ")}.</span></p>}
    {answered === "accepted" && <p className="capp-toast is-good" role="status">Acordo aceito! A CredCompras vai confirmar e os novos boletos aparecem aqui.</p>}
    {answered === "rejected" && <p className="capp-toast is-good" role="status">Proposta recusada. Se quiser outra condição, fale com o Atendimento.</p>}
    {answered === "erro" && <p className="capp-toast is-bad" role="alert">Não foi possível registrar o seu pedido de acordo. Tente novamente.</p>}
    {answered === "expired" && <p className="capp-toast is-bad" role="alert">Esta proposta não está mais disponível.</p>}

    <section className="customer-dashboard-summary" aria-labelledby="customer-summary-title">
      <div className="capp-section-head"><div><h2 id="customer-summary-title">Resumo do mês</h2><p className="capp-muted capp-month-label">{month.label}</p></div><Link className="action-control" href="/cliente/pagamentos">Ver pagamentos <ChevronRight size={16} aria-hidden /></Link></div>
      <div className="oc-stats-grid">
        <Link href={`/cliente/pagamentos?status=pagos&periodo=${month.period}`} className="oc-stat-link"><OrbynCard className="oc-stat-card">
          <OrbynCardHeader className="oc-stat-heading"><span>Pago neste mês</span><CheckCircle2 size={18} aria-hidden /></OrbynCardHeader>
          <OrbynCardContent><strong className="sensitive-value oc-stat-value">{money(month.paid)}</strong></OrbynCardContent>
          <OrbynCardFooter><span className="customer-dashboard-stat-note">Pela data do pagamento registrado</span></OrbynCardFooter>
        </OrbynCard></Link>
        <Link href={`/cliente/pagamentos?status=aberto&periodo=${month.period}`} className="oc-stat-link"><OrbynCard className="oc-stat-card">
          <OrbynCardHeader className="oc-stat-heading"><span>A vencer neste mês</span><Wallet size={18} aria-hidden /></OrbynCardHeader>
          <OrbynCardContent><strong className="sensitive-value oc-stat-value">{money(month.upcoming)}</strong></OrbynCardContent>
          <OrbynCardFooter><span className="customer-dashboard-stat-note">Vencimentos ainda em aberto</span></OrbynCardFooter>
        </OrbynCard></Link>
        <Link href="/cliente/pagamentos?status=atraso" className="oc-stat-link"><OrbynCard className="oc-stat-card">
          <OrbynCardHeader className="oc-stat-heading"><span>Total em atraso</span><AlertTriangle size={18} aria-hidden /></OrbynCardHeader>
          <OrbynCardContent><strong className="sensitive-value oc-stat-value">{money(month.overdue)}</strong></OrbynCardContent>
          <OrbynCardFooter><span className="customer-dashboard-stat-note">Todos os meses até hoje</span></OrbynCardFooter>
        </OrbynCard></Link>
      </div>
    </section>

    <div className="oc-home-overview">
    <OrbynCard className="customer-dashboard-priority" aria-labelledby="customer-next-step-title">
      <OrbynCardHeader>
        <h2 id="customer-next-step-title">Próximo passo</h2>
        <OrbynCardDescription>O que precisa da sua atenção agora.</OrbynCardDescription>
      </OrbynCardHeader>
      <OrbynCardContent className={`capp-home-hero${featured && !pendingContract ? "" : " is-clear"}`}>
        {pendingContract ? <>
          <FileSignature size={30} aria-hidden />
          <h3 id="customer-priority-title">Revise e aceite o contrato</h3>
          <p className="capp-home-hero-detail">{pendingContract.product} · {pendingContract.store}. O aceite libera a etapa de pagamento.</p>
          <NextLink href={`/cliente/compras/${pendingContract.sale_id}#contrato`} className="capp-home-hero-cta">Ler e aceitar contrato <ChevronRight size={17} aria-hidden /></NextLink>
        </> : featured ? <>
          <div className="capp-finance-feature-head"><h3 id="customer-priority-title" className="customer-dashboard-ticket-label">{featured.label} · {featured.purchase.store}</h3><span className={`capp-pill ${featured.late ? "is-bad" : "is-info"}`}>{featured.late ? "Em atraso" : featured.label === "Entrada" ? "Entrada pendente" : "A vencer"}</span></div>
          <strong className="sensitive-value capp-home-hero-amount">{money(Number(featured.amount_cents))}</strong>
          <p className="capp-home-hero-detail">{featured.purchase.product}{featured.label !== "Entrada" && <> · {featured.late ? "Venceu" : "Vence"} em <time dateTime={featured.due_on}>{longDay(featured.due_on)}</time></>}</p>
          <div className="capp-hero-bottom customer-dashboard-payment-actions">
            {showPix && <InstallmentPix saleId={featured.purchase.sale_id} number={featuredNumber}
              agreement={featured.agreementNumber !== undefined} existingBoleto={Boolean(boletoPix)} primary buttonClassName="capp-home-hero-cta"
              label={featured.late ? "Pagar parcela em atraso com Pix" : "Pagar próxima parcela com Pix"}
              item={`${featured.label} · ${featured.purchase.store} · ${money(featured.amount_cents)}`} />}
            <div className="capp-pay-actions">
              {boletoUrl && <a className={showPix ? "capp-button is-secondary" : "capp-home-hero-cta"} href={boletoUrl} target="_blank" rel="noreferrer">Abrir boleto</a>}
              {boletoLine && !boletoUrl && <CopyButton value={boletoLine} label="Copiar código do boleto" className={showPix ? "capp-button is-secondary" : "capp-home-hero-cta"} />}
              <NextLink href={paymentHref(featured)} className={showPix || hasBoleto ? "capp-button is-secondary" : "capp-home-hero-cta"}>{featured.label === "Entrada" ? "Pagar entrada" : "Ver detalhes da parcela"} <ArrowUpRight size={18} aria-hidden /></NextLink>
            </div>
          </div>
        </> : paused ? <>
          <ReceiptText size={30} aria-hidden />
          <h3 id="customer-priority-title">{paused.kind === "review" ? "Comprovante em análise" : "Cobrança em atualização"}</h3>
          <p className="capp-home-hero-detail">{paused.item.label} · {paused.item.purchase.store}. {paused.kind === "review" ? "Aguarde a conferência antes de pagar novamente." : "Aguarde a atualização da cobrança antes de tentar pagar."}</p>
          <NextLink href={focusProof ? requestThreadHref(focusProof.key) : paymentHref(paused.item)} className="capp-home-hero-cta">{focusProof ? "Acompanhar comprovante" : "Ver situação"} <ChevronRight size={17} aria-hidden /></NextLink>
        </> : unavailable ? <>
          <Wallet size={28} aria-hidden />
          <h3 id="customer-priority-title">Pagamento ainda indisponível</h3>
          <p className="capp-home-hero-detail">{unavailable.label} · {unavailable.purchase.product} · {unavailable.purchase.store}</p>
          <NextLink href={paymentHref(unavailable)} className="capp-home-hero-cta">Acompanhar cobrança <ChevronRight size={17} aria-hidden /></NextLink>
        </> : blockedPurchase ? <>
          <FileSignature size={30} aria-hidden />
          <h3 id="customer-priority-title">Contrato indisponível para pagamento</h3>
          <p className="capp-home-hero-detail">{blockedPurchase.product} · {blockedPurchase.store}</p>
          <NextLink href={`/cliente/compras/${blockedPurchase.sale_id}`} className="capp-home-hero-cta">Ver situação da compra <ChevronRight size={17} aria-hidden /></NextLink>
        </> : <>
          <CheckCircle2 size={30} aria-hidden /><h3 id="customer-priority-title">Nenhum pagamento em aberto</h3>
          <p className="capp-home-hero-detail">{overview.purchases.length ? "Consulte seus recibos e acompanhe os detalhes das suas compras." : "Quando fizer uma compra, os próximos pagamentos aparecem aqui."}</p>
          <NextLink href={overview.purchases.length ? "/cliente/pagamentos?status=pagos" : "/cliente/lojas"} className="capp-home-hero-cta">{overview.purchases.length ? "Ver meus recibos" : "Conhecer lojas parceiras"}<ChevronRight size={17} aria-hidden /></NextLink>
        </>}
      </OrbynCardContent>
    </OrbynCard>

    <OrbynCard className="capp-home-purchases" aria-labelledby="customer-purchases-title">
      <OrbynCardHeader className="capp-section-head"><div><h2 id="customer-purchases-title">Suas compras</h2><OrbynCardDescription>{purchases.length ? "Acompanhe suas compras mais recentes." : "Seus produtos e contratos ficam aqui."}</OrbynCardDescription></div><Link className="action-control" href="/cliente/compras">Ver todas <ChevronRight size={16} aria-hidden /></Link></OrbynCardHeader>
      <OrbynCardContent>
      {!purchases.length && <div className="capp-empty"><span><ShoppingBag size={30} aria-hidden /></span><strong>Nenhuma compra ainda</strong><small>Suas compras no crediário aparecerão aqui.</small><Link href="/cliente/lojas" className="capp-button is-secondary">Conhecer lojas parceiras</Link></div>}
      <div className="capp-list">{purchases.map((purchase) => {
        const pending = items.filter((item) => item.purchase.sale_id === purchase.sale_id);
        const agreement = purchase.agreement?.status === "active" || purchase.agreement?.status === "completed";
        const installments = agreement ? purchase.agreement!.installments : purchase.installments;
        const paid = installments.filter((item) => item.status === "paid").length;
        const cancelled = purchase.status === "cancelled";
        const overdue = pending.some((item) => item.late);
        const contractPending = purchase.status === "active" && purchase.contract?.status === "pending";
        const finished = !cancelled && (purchase.status === "paid" || installments.length > 0) && purchaseOutstandingCents(purchase) === 0;
        const status = cancelled ? "Cancelada" : contractPending ? "Contrato pendente" : overdue ? "Em atraso" : finished ? "Quitada" : "Em andamento";
        const progressText = `${paid} de ${installments.length} ${agreement ? "pagamentos do acordo pagos" : "parcelas pagas"}`;
        return <Link key={purchase.sale_id} href={`/cliente/compras/${purchase.sale_id}${contractPending ? "#contrato" : ""}`} className="capp-row capp-home-purchase-row">
          <span className="capp-row-icon"><ShoppingBag size={22} aria-hidden /></span>
          <span className="capp-row-main"><strong>{purchase.product}</strong><small>{purchase.store}</small>{!cancelled && installments.length > 0 && <><small>{progressText}</small>{installments.length <= 24 ? <Carne statuses={installments.map((item) => item.status)} text={progressText} /> : <Progress value={paid} max={installments.length} text={progressText} />}</>}</span>
          <span className="capp-purchase-end"><span className={`capp-pill ${cancelled ? "" : overdue ? "is-bad" : finished ? "is-good" : "is-info"}`}>{status}</span><ChevronRight size={18} aria-hidden /></span>
        </Link>;
      })}</div>
      </OrbynCardContent>
    </OrbynCard>
    </div>

    <OrbynCard className="oc-home-payments" aria-labelledby="customer-payments-title">
      <OrbynCardHeader className="capp-section-head">
        <h2 id="customer-payments-title">Meus pagamentos</h2>
        <Link href="/cliente/pagamentos" className="action-control">Ver todos <ChevronRight size={16} aria-hidden /></Link>
      </OrbynCardHeader>
      <OrbynCardContent className="oc-home-payments-content">
      {featured && featuredPlan.length > 0 && <Link href={`/cliente/compras/${featured.purchase.sale_id}`} className="capp-card customer-dashboard-carne" aria-label={`${featuredProgress}. ${featured.purchase.product}. Ver a compra`}>
        <span className="customer-dashboard-ring" aria-hidden="true"><svg viewBox="0 0 64 64"><circle cx="32" cy="32" r="26" /><circle cx="32" cy="32" r="26" pathLength={1} style={{ strokeDasharray: `${featuredPaid / featuredPlan.length} 1` }} /></svg></span>
        <span><strong>{featuredProgress}</strong><small>{featured.purchase.product}. Faltam <span className="sensitive-value">{money(featuredLeft)}</span>.</small></span>
        {featuredPlan.length <= 24 && <Carne statuses={featuredPlan.map((item) => item.status)} text={featuredProgress} />}
      </Link>}

      {needsAttention && <section className="capp-section customer-dashboard-attention" aria-labelledby="customer-attention-title">
        <div className="capp-section-head"><h3 id="customer-attention-title" className="capp-form-title">Precisa da sua atenção</h3></div>
        {otherLateCount > 0 && <Link href="/cliente/pagamentos?status=atraso" className="capp-alert"><AlertTriangle size={21} aria-hidden /><span><strong>{otherLateCount} {otherLateCount === 1 ? "pagamento em atraso" : "pagamentos em atraso"}</strong><small>Confira os valores ou peça uma renegociação.</small></span><ChevronRight size={18} aria-hidden /></Link>}
        {requests.length > 0 && <Link href="/cliente/atendimento#pedidos" className="capp-row"><span className="capp-row-icon"><Headset size={21} aria-hidden /></span><span className="capp-row-main"><strong>{requests.some((request) => request.status === "answered") ? "Seu atendimento tem resposta" : "Estamos acompanhando seu pedido"}</strong><small>{requests.length} pedido{requests.length === 1 ? "" : "s"} em acompanhamento</small></span><ChevronRight size={18} aria-hidden /></Link>}
      </section>}
      <div className="capp-finance-links" aria-label="Recibos e comprovantes">
        {lastPayment ? <div className="capp-card">
          <div className="capp-finance-feature-head">
            <h3 className="capp-form-title">{lastPaymentDay ? "Último recibo" : "Recibo disponível"}</h3>
            <strong className="sensitive-value">{money(lastPayment.cents)}</strong>
          </div>
          <p className="capp-muted">{lastPayment.label} · {lastPayment.product}{lastPaymentDay && <> · Pago em <time dateTime={lastPaymentDay}>{dayLong(lastPaymentDay)}</time></>}</p>
          <div className="capp-finance-toolbar">
            <a href={`/api/cliente/documento?tipo=recibo&compra=${lastPayment.saleId}&${lastPayment.receipt}`} className="capp-button is-secondary"><ReceiptText size={17} aria-hidden /> Baixar recibo</a>
            <Link href={paymentListHref({ status: "pagos", purchase: lastPayment.saleId, period: lastPaymentDay?.slice(0, 7) })} className="capp-back-link action-control">Ver histórico da compra <ChevronRight size={16} aria-hidden /></Link>
          </div>
        </div> : <Link href="/cliente/pagamentos?status=pagos" className="capp-row"><span className="capp-row-icon"><ReceiptText size={20} aria-hidden /></span><span className="capp-row-main"><strong>Histórico e recibos</strong><small>Os recibos aparecem após a confirmação do pagamento.</small></span><ChevronRight size={18} aria-hidden /></Link>}
        {openProof && <Link href={requestThreadHref(openProof.key)} className="capp-row"><span className="capp-row-icon"><Headset size={20} aria-hidden /></span><span className="capp-row-main"><strong>Pedido de conferência em análise</strong><small>{openProof.product ? `${openProof.product} · ` : ""}Aberto em <time dateTime={openProof.day}>{dayLong(openProof.day)}</time></small><small>Acompanhar no Atendimento</small></span><ChevronRight size={18} aria-hidden /></Link>}
      </div>
      </OrbynCardContent>
    </OrbynCard>

    <Suspense fallback={null}><Proposals token={token} /></Suspense>
    <Suspense fallback={null}><AgreementOffers token={token} result={offerResult} /></Suspense>

    <section className="capp-section customer-dashboard-shortcuts" aria-labelledby="customer-shortcuts-title">
      <div className="capp-section-head"><h2 id="customer-shortcuts-title">Ações rápidas</h2></div>
      <nav className="capp-quick" aria-label="Acesso rápido">
        <Link href={supportHref("comprovante", proofPurchase?.sale_id)}><span><ReceiptText size={23} aria-hidden /></span>Enviar comprovante</Link>
        <Link href="/cliente/documentos"><span><FileSignature size={23} aria-hidden /></span>Contratos e recibos</Link>
        <Link href="/cliente/negociar"><span><RefreshCcw size={23} aria-hidden /></span>Renegociar</Link>
        <Link href="/cliente/atendimento"><span><Headset size={23} aria-hidden /></span>Atendimento</Link>
      </nav>
    </section>

    <Suspense fallback={null}><HomeExtras token={token} cpf={overview.cpf} /></Suspense>
  </div>;
}
