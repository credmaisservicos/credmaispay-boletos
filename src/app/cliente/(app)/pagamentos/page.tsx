import { IntentLink as Link } from "@/components/intent-link";
import { CalendarDays, CheckCircle2, ChevronLeft, ChevronRight, Lock, Medal, ReceiptText } from "lucide-react";
import { Progress } from "../progress";
import { requireCustomerOverview, openItems, proofPendingSales } from "@/lib/customer/session";
import { customerPayments, paymentHref } from "@/lib/customer/payments";
import { daysLate, dayLong, localDay, money } from "../format";
import { PayCard } from "../pay-card";
import { PaymentHistory, PaymentTabs, type PaymentCounts } from "./payment-history";
import { isMonthPeriod } from "../payment-period";

type Params = { status?: string; item?: string; periodo?: string; compra?: string };

export default async function CustomerPaymentsPage({ searchParams }: { searchParams: Promise<Params> }) {
  const overview = await requireCustomerOverview();
  const params = await searchParams;
  const items = openItems(overview);
  const payments = customerPayments(overview);
  const period = isMonthPeriod(params.periodo) ? params.periodo : undefined;
  const periodQuery = period ? `&periodo=${period}` : "";
  const inMonth = items.filter((item) => !period || item.due_on.startsWith(period));
  const late = inMonth.filter((item) => item.late);
  const upcoming = inMonth.filter((item) => !item.late);
  const selected = items.find((item) => item.key === params.item);
  const status = ["atraso", "aberto", "pagos"].includes(params.status ?? "") ? params.status! : selected ? (selected.late ? "atraso" : "aberto") : late.length ? "atraso" : "aberto";
  const visible = status === "atraso" ? late : upcoming;
  const detail = status !== "pagos" && selected && visible.some((item) => item.key === selected.key) ? selected : null;
  const paidDetail = !detail && params.item ? payments.find((payment) => `${payment.saleId}-${payment.label}` === params.item) : null;
  const proofPending = proofPendingSales(overview);
  const monthTotals = new Map<string, number>();
  for (const payment of payments) {
    if (!payment.at) continue;
    const month = localDay(payment.at).slice(0, 7);
    monthTotals.set(month, (monthTotals.get(month) ?? 0) + payment.cents);
  }
  const months = [...monthTotals.entries()].sort((a, b) => a[0].localeCompare(b[0])).slice(-12);
  const maxMonth = Math.max(1, ...months.map(([, cents]) => cents));
  const paidInstallments = overview.purchases.flatMap((purchase) => purchase.installments.filter((item) => item.status === "paid" && item.paid_at));
  const onTime = paidInstallments.filter((item) => localDay(item.paid_at!) <= item.due_on).length;
  const badges = [
    { done: paidInstallments.length >= 1, label: "Primeiro pagamento" },
    { done: onTime >= 3, label: "3 parcelas em dia" },
    { done: onTime >= 6, label: "6 parcelas em dia" },
    { done: overview.purchases.some((purchase) => purchase.status !== "cancelled" && purchase.installments.length > 0 && !items.some((item) => item.purchase.sale_id === purchase.sale_id)), label: "Compra quitada" },
    { done: paidInstallments.length > 0 && onTime === paidInstallments.length, label: "Sempre em dia" },
  ];
  const dueByMonth = new Map<string, typeof items>();
  for (const item of items) dueByMonth.set(item.due_on.slice(0, 7), [...(dueByMonth.get(item.due_on.slice(0, 7)) ?? []), item]);
  const monthName = (month: string) => new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-15T12:00:00Z`));
  const purchases = overview.purchases.filter((purchase) => payments.some((item) => item.saleId === purchase.sale_id)).map((purchase) => ({ id: purchase.sale_id, product: purchase.product }));
  const counts = { atraso: items.filter((item) => item.late).length, aberto: items.filter((item) => !item.late).length, pagos: payments.length };
  const monthCounts: Record<string, PaymentCounts> = {};
  for (const item of items) {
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
    <div className="capp-page-heading"><h1 className="capp-title">Pagamentos</h1><p>Suas parcelas, do vencimento ao recibo.</p></div>
    <PaymentTabs status={status} counts={counts} monthCounts={monthCounts} />
    {paidDetail && <section className="capp-card capp-payment-confirmed" id="detalhe" aria-label="Pagamento confirmado">
      <div role="status"><CheckCircle2 size={28} aria-hidden /><h2>Pagamento confirmado</h2><p>{paidDetail.label} · {paidDetail.product}</p><strong className="sensitive-value">{money(paidDetail.cents)}</strong></div>
      <a className="capp-button" href={`/api/cliente/documento?tipo=recibo&compra=${paidDetail.saleId}&${paidDetail.receipt}`}><ReceiptText size={18} aria-hidden /> Baixar recibo</a>
      <Link className="capp-button is-secondary" href={`/cliente/pagamentos?status=pagos${periodQuery}`}>Ver pagamentos realizados</Link>
    </section>}
    {status === "pagos" ? <>
      <PaymentHistory payments={payments.map(({ at, ...item }) => ({ ...item, day: at ? localDay(at) : null }))} purchases={purchases} today={overview.today} />
    </> : <>
      <form action="/cliente/pagamentos" className="capp-form capp-period-filter">
        <input type="hidden" name="status" value={status} />
        <label htmlFor="payment-month">Mês de vencimento</label>
        <div className="capp-pay-actions"><input key={period ?? "all"} id="payment-month" type="month" name="periodo" defaultValue={period ?? ""} /><button type="submit" className="capp-button is-secondary">Filtrar</button></div>
        {period && <p className="capp-muted">{monthName(period)} · <Link className="action-control" href={`/cliente/pagamentos?status=${status}`}>Ver todo o período</Link></p>}
      </form>
      {detail && <section className="capp-section capp-payment-detail" id="detalhe" aria-label="Detalhes do pagamento">
        <Link className="capp-back-link action-control" href={`/cliente/pagamentos?status=${status}${periodQuery}`}><ChevronLeft size={17} aria-hidden /> Voltar à lista</Link>
        <PayCard key={detail.key} title={detail.label} subtitle={`${detail.purchase.product} · ${detail.purchase.store}`} due_on={detail.due_on} amount_cents={detail.amount_cents}
          state={detail.late ? "late" : "open"} lateDays={detail.late ? daysLate(detail.due_on, overview.today) : undefined}
          boleto_url={detail.boleto_url} digitable_line={detail.digitable_line} has_boleto_charge={detail.has_boleto_charge} pix={detail.pix} today={overview.today}
          pixFor={detail.number ? { saleId: detail.purchase.sale_id, number: detail.number } : detail.agreementNumber ? { saleId: detail.purchase.sale_id, number: detail.agreementNumber, agreement: true } : undefined}
          saleId={detail.purchase.sale_id} proofPending={proofPending.has(detail.purchase.sale_id)}
          lateCharges={detail.late && detail.original_cents !== undefined && detail.amount_cents > detail.original_cents ? { original_cents: detail.original_cents, fee_bps: overview.late_fee_bps, interest_bps: overview.late_interest_monthly_bps } : undefined} />
        <Link className="capp-back-link action-control" href={`/cliente/compras/${detail.purchase.sale_id}`}>Ver compra e contrato <ChevronRight size={17} aria-hidden /></Link>
      </section>}
      <section className="capp-section" aria-label={status === "atraso" ? "Pagamentos em atraso" : "Próximos pagamentos"}>
        <div className="capp-list-summary"><span>{status === "atraso" ? "Total em atraso" : "Total a vencer"}</span><strong className="sensitive-value">{money(visible.reduce((sum, item) => sum + Number(item.amount_cents), 0))}</strong></div>
        {visible.length === 0 ? <div className="capp-empty"><span><CheckCircle2 size={30} aria-hidden /></span><strong>{status === "atraso" ? "Nenhum pagamento em atraso" : "Nenhum pagamento a vencer"}{period ? " neste mês" : ""}</strong><small>{status === "atraso" ? "Continue acompanhando os próximos vencimentos." : "Seus próximos pagamentos aparecerão aqui."}</small><Link href={`/cliente/pagamentos?status=${status === "atraso" ? "aberto" : "pagos"}`} className="capp-button is-secondary">{status === "atraso" ? "Ver próximos pagamentos" : "Ver histórico e recibos"}</Link></div>
          : <div className="capp-payment-list">{visible.map((item) => <Link key={item.key} href={paymentHref(item, period)} className={`capp-payment-row${item.key === detail?.key ? " is-selected" : ""}`} aria-current={item.key === detail?.key ? "true" : undefined}>
            <span className={`capp-row-icon${item.late ? " is-late" : ""}`}><ReceiptText size={20} aria-hidden /></span>
            <span className="capp-row-main"><strong>{item.purchase.product}</strong><small>{item.purchase.store} · {item.label}</small><small className={item.late ? "capp-text-bad" : undefined}>{item.late ? "Venceu" : "Vence"} em {dayLong(item.due_on)}{proofPending.has(item.purchase.sale_id) ? " · Comprovante em análise" : ""}</small></span>
            <span className="capp-payment-row-end"><strong className="sensitive-value">{money(Number(item.amount_cents))}</strong><span>Ver e pagar <ChevronRight size={14} aria-hidden /></span></span>
          </Link>)}</div>}
        {status === "atraso" && late.length > 0 && <Link href={`/cliente/negociar?compra=${late[0].purchase.sale_id}`} className="capp-button is-secondary">Preciso renegociar</Link>}
      </section>
      {items.length > 1 && <Link href={new Set(items.map((item) => item.purchase.sale_id)).size === 1 ? `/cliente/compras/${items[0].purchase.sale_id}#quitacao` : "/cliente/compras"} className="capp-row"><span className="capp-row-icon"><CheckCircle2 size={20} aria-hidden /></span><span className="capp-row-main"><strong>Quer antecipar ou quitar?</strong><small>Escolha uma compra e consulte o valor para hoje.</small></span><ChevronRight size={18} aria-hidden /></Link>}
    </>}

    <details className="capp-card capp-fold"><summary><CalendarDays size={18} aria-hidden /> Calendário completo de vencimentos <ChevronRight size={17} aria-hidden /></summary><div className="capp-fold-body">
      {dueByMonth.size === 0 ? <p className="capp-muted">Nenhum pagamento em aberto.</p> : [...dueByMonth.entries()].map(([month, dueItems]) => <div key={month} className="capp-list"><div className="capp-split"><strong>{monthName(month)}</strong><span className="sensitive-value">{money(dueItems.reduce((sum, item) => sum + Number(item.amount_cents), 0))}</span></div>{dueItems.map((item) => <Link key={item.key} href={paymentHref(item)} className="capp-row"><span className="capp-row-main"><strong>{dayLong(item.due_on)}</strong><small>{item.label} · {item.purchase.product}{item.late ? " · Em atraso" : ""}</small></span><strong className="sensitive-value">{money(Number(item.amount_cents))}</strong></Link>)}</div>)}
      <a className="capp-button is-secondary" href="/api/cliente/calendario">Adicionar à agenda do celular</a>
    </div></details>
    {payments.length > 0 && <details className="capp-card capp-fold"><summary><Medal size={18} aria-hidden /> Seu progresso <ChevronRight size={17} aria-hidden /></summary><div className="capp-fold-body">
      <h2 className="capp-form-title">Pagamentos por mês</h2>
      <div className="capp-month-bars" role="list" aria-label="Total pago por mês">{months.map(([month, cents]) => <div key={month} role="listitem"><span aria-hidden style={{ height: `${Math.max(4, Math.round(cents / maxMonth * 100))}%` }} /><small><span className="sr-only">{monthName(month)}: <span className="sensitive-value">{money(cents)}</span></span><span aria-hidden>{month.slice(5)}/{month.slice(2, 4)}</span></small></div>)}</div>
      {paidInstallments.length > 0 && <><h2 className="capp-form-title">Sua pontualidade</h2><p className="capp-muted">{onTime} de {paidInstallments.length} parcelas pagas até o vencimento.</p><Progress large value={onTime} max={paidInstallments.length} text={`${onTime} de ${paidInstallments.length} pagas em dia`} /><div className="capp-badges">{badges.map((badge) => <span key={badge.label} className={badge.done ? "is-done" : ""}>{badge.done ? <Medal size={14} className="inline" aria-hidden /> : <Lock size={14} className="inline" aria-hidden />} {badge.label}<span className="sr-only">{badge.done ? " (conquistado)" : " (ainda não)"}</span></span>)}</div></>}
    </div></details>}
  </>;
}
