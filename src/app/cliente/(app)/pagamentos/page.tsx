import { IntentLink as Link } from "@/components/intent-link";
import { CalendarDays, CheckCircle2, ChevronLeft, ChevronRight, FileSignature, Headset, ReceiptText, RefreshCcw } from "lucide-react";
import { paymentDetailHref, paymentListHref, requestThreadHref, supportHref } from "../navigation.mjs";
import { customerPaymentsAllowed, requireCustomerOverview, openItems, paymentUpdatePendingSales, proofPendingSales, purchaseOutstandingCents } from "@/lib/customer/session";
import { customerPaymentProofs, customerPayments } from "@/lib/customer/payments";
import { getBankConfig } from "@/lib/bank/asaas";
import { daysLate, dayLong, localDay, money } from "../format";
import { PayCard } from "../pay-card";
import { PaymentHistory, PaymentTabs, type PaymentCounts } from "./payment-history";
import { isMonthPeriod, validPaymentPeriod } from "../payment-period";
import { paymentAction } from "../payment-state";
import { CustomerRecordsNav } from "../customer-records-nav";

type Params = { status?: string; item?: string; periodo?: string; compra?: string };

export default async function CustomerPaymentsPage({ searchParams }: { searchParams: Promise<Params> }) {
  const overview = await requireCustomerOverview();
  const params = await searchParams;
  const scope = overview.purchases.find((purchase) => purchase.sale_id === params.compra);
  const allItems = openItems(overview);
  const items = scope ? allItems.filter((item) => item.purchase.sale_id === scope.sale_id) : allItems;
  const contractBlockedPurchases = (scope ? [scope] : overview.purchases).filter((purchase) => purchase.status !== "cancelled" && purchaseOutstandingCents(purchase) > 0 && !customerPaymentsAllowed(purchase));
  const payments = customerPayments(overview);
  const period = isMonthPeriod(params.periodo) ? params.periodo : undefined;
  const inMonth = items.filter((item) => !period || item.due_on.startsWith(period));
  const late = inMonth.filter((item) => item.late);
  const upcoming = inMonth.filter((item) => !item.late);
  const selected = items.find((item) => item.key === params.item);
  const status = ["atraso", "aberto", "pagos"].includes(params.status ?? "") ? params.status! : selected ? (selected.late ? "atraso" : "aberto") : late.length ? "atraso" : "aberto";
  const overduePurchases = new Set(late.map((item) => item.purchase.sale_id));
  const negotiationHref = scope ? "/cliente/negociar?compra=" + scope.sale_id : status === "atraso" && overduePurchases.size === 1
    ? "/cliente/negociar?compra=" + late[0].purchase.sale_id
    : "/cliente/negociar";
  const visible = status === "atraso" ? late : upcoming;
  const filters = { status, period, purchase: scope?.sale_id };
  const paidPeriod = validPaymentPeriod(params.periodo);
  const detail = status !== "pagos" && selected && inMonth.some((item) => item.key === selected.key) ? selected : null;
  const paidDetail = !detail && params.item ? payments.find((payment) => (!scope || payment.saleId === scope.sale_id) && `${payment.saleId}-${payment.label}` === params.item) : null;
  const proofPending = proofPendingSales(overview);
  const paymentUpdatePending = paymentUpdatePendingSales(overview);
  const pixEnabled = Boolean(getBankConfig());
  const actionFor = (item: (typeof items)[number]) => paymentAction(item, proofPending, paymentUpdatePending, pixEnabled);
  const featured = visible.find((item) => actionFor(item) === "ready") ?? visible[0];
  const featuredAction = featured ? actionFor(featured) : null;
  const detailHref = (item: (typeof items)[number], month = period) => paymentDetailHref({ ...filters, status: item.late ? "atraso" : "aberto", period: month }, item.key);
  const proofRequest = detail && overview.requests.find((request) => request.kind === "comprovante" && request.status === "open" && (request.sale_id === detail.purchase.sale_id || request.protocol === detail.purchase.protocol));
  if (detail) return <>
    <section className="capp-finance-section capp-payment-detail capp-finance-anchor" id="detalhe" aria-labelledby="payment-detail-title">
      <Link className="capp-back-link action-control" href={paymentListHref(filters)}><ChevronLeft size={17} aria-hidden /> Voltar à lista de pagamentos</Link>
      <h1 className="capp-title" id="payment-detail-title">Detalhes do pagamento</h1>
      <PayCard key={detail.key} title={detail.label} subtitle={`${detail.purchase.product} · ${detail.purchase.store}`} due_on={detail.due_on} amount_cents={detail.amount_cents}
        state={detail.late ? "late" : "open"} lateDays={detail.late ? daysLate(detail.due_on, overview.today) : undefined}
        boleto_url={detail.boleto_url} digitable_line={detail.digitable_line} has_boleto_charge={detail.has_boleto_charge} pix={detail.pix} pixExpiresAt={detail.purchase.entry_pix_expires_at} today={overview.today}
        pixFor={detail.number !== undefined ? { saleId: detail.purchase.sale_id, number: detail.number } : detail.agreementNumber !== undefined ? { saleId: detail.purchase.sale_id, number: detail.agreementNumber, agreement: true } : undefined}
        saleId={detail.purchase.sale_id} proofPending={proofPending.has(detail.purchase.sale_id)} proofHref={requestThreadHref(proofRequest ? proofRequest.id : undefined)} paymentUpdatePending={paymentUpdatePending.has(detail.purchase.sale_id)}
        lateCharges={detail.late && detail.original_cents !== undefined && detail.amount_cents > detail.original_cents ? { original_cents: detail.original_cents, fee_bps: detail.purchase.late_fee_bps ?? undefined, interest_bps: detail.purchase.late_interest_monthly_bps ?? undefined } : undefined} />
      <nav className="capp-finance-toolbar" aria-label="Ações deste pagamento">
        <Link className="capp-back-link action-control" href={`/cliente/compras/${detail.purchase.sale_id}#parcelas`}>Ver compra e parcelas <ChevronRight size={17} aria-hidden /></Link>
        <Link className="capp-back-link action-control" href={supportHref("duvida", detail.purchase.sale_id, detail.label)}>Pedir ajuda com este pagamento <ChevronRight size={17} aria-hidden /></Link>
      </nav>
    </section>
  </>;

  const monthTotals = new Map<string, number>();
  for (const payment of scope ? payments.filter((item) => item.saleId === scope.sale_id) : payments) {
    if (!payment.at) continue;
    const month = localDay(payment.at).slice(0, 7);
    monthTotals.set(month, (monthTotals.get(month) ?? 0) + payment.cents);
  }
  const months = [...monthTotals.entries()].sort((a, b) => a[0].localeCompare(b[0])).slice(-12);
  const maxMonth = Math.max(1, ...months.map(([, cents]) => cents));
  const dueByMonth = new Map<string, typeof items>();
  for (const item of items) dueByMonth.set(item.due_on.slice(0, 7), [...(dueByMonth.get(item.due_on.slice(0, 7)) ?? []), item]);
  const monthName = (month: string) => new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-15T12:00:00Z`));
  const purchases = overview.purchases.map((purchase) => ({ id: purchase.sale_id, product: purchase.product, description: `${purchase.product} · ${purchase.store} · ${purchase.protocol}` }));
  const counts = { atraso: allItems.filter((item) => item.late).length, aberto: allItems.filter((item) => !item.late).length, pagos: payments.length };
  const monthCounts: Record<string, PaymentCounts> = {};
  for (const item of allItems) {
    const month = item.due_on.slice(0, 7);
    const count = monthCounts[month] ??= { atraso: 0, aberto: 0, pagos: 0 };
    count[item.late ? "atraso" : "aberto"]++;
  }
  for (const payment of payments) {
    if (!payment.at) continue;
    const month = localDay(payment.at).slice(0, 7);
    const count = monthCounts[month] ??= { atraso: 0, aberto: 0, pagos: 0 };
    count.pagos++;
  }

  return <>
    <div className="capp-page-heading"><h1 className="capp-title">Pagamentos</h1>{status !== "pagos" && <p>Pague uma parcela ou acompanhe sua situação.</p>}</div>
    {status === "pagos" && <CustomerRecordsNav current="pagos" />}

    {paidDetail ? <section className="capp-finance-feature capp-finance-anchor" id="detalhe" aria-labelledby="payment-confirmed-title">
      <div className="capp-finance-feature-head"><h2 id="payment-confirmed-title">Pagamento confirmado</h2><span className="capp-pill is-good"><CheckCircle2 size={15} aria-hidden /> Recebido</span></div>
      <strong className="capp-finance-amount sensitive-value">{money(paidDetail.cents)}</strong>
      <p className="capp-muted">{paidDetail.label} · {paidDetail.product}{paidDetail.at && <> · Pago em {dayLong(localDay(paidDetail.at))}</>}</p>
      {paidDetail.dueOn && <p className="capp-muted">Vencimento em <time dateTime={paidDetail.dueOn}>{dayLong(paidDetail.dueOn)}</time></p>}
      <div className="capp-finance-toolbar">
        <a className="capp-button" href={`/api/cliente/documento?tipo=recibo&compra=${paidDetail.saleId}&${paidDetail.receipt}`}><ReceiptText size={18} aria-hidden /> Baixar recibo</a>
        <Link className="capp-back-link action-control" href={paymentListHref({ status: "pagos", period: paidPeriod === "all" ? undefined : paidPeriod, purchase: scope?.sale_id })}>Ver pagamentos realizados <ChevronRight size={17} aria-hidden /></Link>
      </div>
    </section> : status !== "pagos" && featured && <section className="capp-finance-feature" aria-labelledby="featured-payment-title">
      <div className="capp-finance-feature-head">
        <h2 id="featured-payment-title">{featured.late ? "Pagamento em atraso" : "Próximo pagamento"}</h2>
        <span className={`capp-pill ${featured.late && featuredAction === "ready" ? "is-bad" : "is-info"}`}>{featuredAction === "review" ? "Comprovante em análise" : featuredAction === "updating" ? "Cobrança em atualização" : featuredAction === "awaiting" ? "Cobrança indisponível" : featured.late ? "Em atraso" : "A vencer"}</span>
      </div>
      <strong className="capp-finance-amount sensitive-value">{money(featured.amount_cents)}</strong>
      <p className="capp-muted">{featured.label} · {featured.purchase.product} · {featured.purchase.store}</p>
      <p className="capp-muted">{featured.label === "Entrada" ? "Entrada da compra" : <>{featured.late ? "Venceu" : "Vence"} em <time dateTime={featured.due_on}>{dayLong(featured.due_on)}</time></>}</p>
      {(featuredAction === "review" || featuredAction === "updating") && <p className="capp-pay-note" role="status">Aguarde a conferência antes de pagar novamente.</p>}
      <Link href={detailHref(featured)} className={`capp-button${featuredAction === "ready" ? "" : " is-secondary"}`}>{featuredAction === "ready" ? featured.label === "Entrada" ? "Pagar entrada" : "Pagar esta parcela" : "Acompanhar cobrança"} <ChevronRight size={17} aria-hidden /></Link>
    </section>}

    <div id="lista" className="capp-finance-section capp-finance-anchor">
    <PaymentTabs status={status} counts={counts} monthCounts={monthCounts} purchaseIds={purchases.map((purchase) => purchase.id)} />
    {status !== "pagos" && contractBlockedPurchases.length > 0 && <section className="capp-section" aria-label="Compras aguardando contrato">
      <div className="capp-section-head"><h2>Compras aguardando contrato</h2></div>
      <div className="capp-list">{contractBlockedPurchases.map((purchase) => <Link key={purchase.sale_id} href={`/cliente/compras/${purchase.sale_id}${purchase.contract?.status === "pending" ? "#contrato" : ""}`} className="capp-row">
        <span className="capp-row-icon"><FileSignature size={20} aria-hidden /></span><span className="capp-row-main"><strong>{purchase.product}</strong><small>{purchase.store}</small><small>{purchase.contract?.status === "pending" ? "Ler e aceitar contrato" : "Contrato indisponível. Consulte a compra para saber como falar com a loja."}</small></span><ChevronRight size={18} aria-hidden />
      </Link>)}</div>
    </section>}
    {status === "pagos" ? <>
      <PaymentHistory payments={payments.map(({ at, ...item }) => ({ ...item, day: at ? localDay(at) : null }))}
        proofs={customerPaymentProofs(overview).map((proof) => ({ ...proof, href: requestThreadHref(proof.key) }))}
        purchases={purchases} today={overview.today} />
    </> : <>
      <form action="/cliente/pagamentos#lista" className="capp-form capp-period-filter">
        <input type="hidden" name="status" value={status} />
        <label htmlFor="payment-month">Mês de vencimento</label>
        <input key={`periodo-${period ?? "all"}`} id="payment-month" type="month" name="periodo" defaultValue={period ?? ""} />
        <label htmlFor="payment-purchase">Compra</label>
        <select id="payment-purchase" name="compra" key={`compra-${scope?.sale_id ?? "all"}`} defaultValue={scope?.sale_id ?? ""}><option value="">Todas as compras</option>{purchases.map((purchase) => <option value={purchase.id} key={purchase.id}>{purchase.description}</option>)}</select>
        <div className="capp-finance-toolbar"><button type="submit" className="capp-button is-secondary">Aplicar filtros</button>
          {(period || scope) && <Link className="capp-back-link action-control" href={paymentListHref({ status })}>Limpar filtros</Link>}
        </div>
      </form>
      <section className="capp-section" aria-label={status === "atraso" ? "Pagamentos em atraso" : "Próximos pagamentos"}>
        <div className="capp-list-summary"><span>{status === "atraso" ? "Total em atraso" : "Total a vencer"}{period || scope ? " neste filtro" : ""}</span><strong className="sensitive-value">{money(visible.reduce((sum, item) => sum + Number(item.amount_cents), 0))}</strong></div>
        {visible.length === 0 ? <div className="capp-empty"><span><CheckCircle2 size={30} aria-hidden /></span><strong>{status === "atraso" ? "Nenhum pagamento em atraso" : "Nenhum pagamento a vencer"}{period || scope ? " neste filtro" : ""}</strong><Link href={paymentListHref({ ...filters, status: status === "atraso" ? "aberto" : "pagos" })} className="capp-button is-secondary">{status === "atraso" ? "Ver próximos pagamentos" : "Ver histórico e recibos"}</Link></div>
          : <div className="capp-payment-list">{visible.map((item) => <Link key={item.key} href={detailHref(item)} className="capp-payment-row">
            <span className={`capp-row-icon${item.late ? " is-late" : ""}`}><ReceiptText size={20} aria-hidden /></span>
            <span className="capp-row-main"><strong>{item.label} · {item.purchase.product}</strong><small>{item.purchase.store}</small><small className={item.late ? "capp-text-bad" : undefined}>{item.label === "Entrada" ? "Entrada pendente" : `${item.late ? "Venceu" : "Vence"} em ${dayLong(item.due_on)}`}{proofPending.has(item.purchase.sale_id) ? " · Comprovante em análise" : paymentUpdatePending.has(item.purchase.sale_id) ? " · Cobrança em atualização" : ""}</small></span>
            <span className="capp-payment-row-end"><strong className="sensitive-value">{money(Number(item.amount_cents))}</strong><span>{actionFor(item) === "ready" ? "Pagar" : "Ver situação"} <ChevronRight size={14} aria-hidden /></span></span>
          </Link>)}</div>}
      </section>
      {items.length > 1 && <Link href={new Set(items.map((item) => item.purchase.sale_id)).size === 1 ? `/cliente/compras/${items[0].purchase.sale_id}#quitacao` : "/cliente/compras"} className="capp-row"><span className="capp-row-icon"><CheckCircle2 size={20} aria-hidden /></span><span className="capp-row-main"><strong>Quer antecipar ou quitar?</strong><small>Escolha uma compra e consulte o valor para hoje.</small></span><ChevronRight size={18} aria-hidden /></Link>}
    </>}
    </div>

    <nav className="capp-finance-links" aria-label="Ferramentas de pagamento">
      <Link href={supportHref("comprovante", scope?.sale_id)} className="capp-row"><span className="capp-row-icon"><ReceiptText size={18} aria-hidden /></span><span className="capp-row-main"><strong>Enviar comprovante</strong><small>Se o pagamento ainda não apareceu</small></span><ChevronRight size={16} aria-hidden /></Link>
      <Link href={negotiationHref} className="capp-row"><span className="capp-row-icon"><RefreshCcw size={18} aria-hidden /></span><span className="capp-row-main"><strong>Renegociar</strong><small>Simular condições e enviar uma proposta</small></span><ChevronRight size={16} aria-hidden /></Link>
      <Link href={supportHref("duvida", scope?.sale_id)} className="capp-row"><span className="capp-row-icon"><Headset size={18} aria-hidden /></span><span className="capp-row-main"><strong>Pedir ajuda</strong><small>Falar com o Atendimento</small></span><ChevronRight size={16} aria-hidden /></Link>
    </nav>

    <details className="capp-card capp-fold"><summary><CalendarDays size={18} aria-hidden /> {scope ? "Calendário desta compra" : "Calendário de vencimentos"} <ChevronRight size={17} aria-hidden /></summary><div className="capp-fold-body">
      {dueByMonth.size === 0 ? <p className="capp-muted">Nenhum pagamento em aberto.</p> : [...dueByMonth.entries()].map(([month, dueItems]) => <div key={month} className="capp-list"><div className="capp-split"><strong>{monthName(month)}</strong><span className="sensitive-value">{money(dueItems.reduce((sum, item) => sum + Number(item.amount_cents), 0))}</span></div>{dueItems.map((item) => <Link key={item.key} href={detailHref(item, month)} className="capp-row"><span className="capp-row-main"><strong>{dayLong(item.due_on)}</strong><small>{item.label} · {item.purchase.product}{item.late ? " · Em atraso" : ""}</small></span><strong className="sensitive-value">{money(Number(item.amount_cents))}</strong></Link>)}</div>)}
      <a className="capp-button is-secondary" href="/api/cliente/calendario">Adicionar todos os vencimentos à agenda</a>
    </div></details>
    {months.length > 0 && <details className="capp-card capp-fold"><summary><ReceiptText size={18} aria-hidden /> {scope ? "Pagamentos desta compra por mês" : "Pagamentos por mês"} <ChevronRight size={17} aria-hidden /></summary><div className="capp-fold-body">
      <div className="capp-month-bars" role="list" aria-label="Total pago por mês">{months.map(([month, cents]) => <div key={month} role="listitem"><span aria-hidden style={{ height: `${Math.max(4, Math.round(cents / maxMonth * 100))}%` }} /><small><span className="sr-only">{monthName(month)}: <span className="sensitive-value">{money(cents)}</span></span><span aria-hidden>{month.slice(5)}/{month.slice(2, 4)}</span></small></div>)}</div>
    </div></details>}
  </>;
}
