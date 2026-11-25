"use client";

import { useSearchParams } from "next/navigation";
import { IntentLink as Link } from "@/components/intent-link";
import { CheckCircle2, Receipt } from "lucide-react";
import { dayLong, money } from "../format";
import { isMonthPeriod, paymentInPeriod, validPaymentPeriod } from "../payment-period";
import type { CustomerPaymentKind } from "@/lib/customer/payments";

type Payment = { key: string; day: string | null; dueOn?: string | null; kind?: CustomerPaymentKind; label: string; saleId: string; product: string; cents: number; /** Receipt query (parcela=N, acordo=N, entrada=1). */ receipt: string };
type Proof = { key: string; saleId: string | null; product: string | null; day: string; answeredDay: string | null; status: string; href: string };
export type PaymentCounts = { atraso: number; aberto: number; pagos: number };
const PAYMENT_KIND = { entry: "Entrada da compra", installment: "Parcela original", agreement: "Renegociação" };
const PROOF_STATUS: Record<string, string> = { open: "Em análise", answered: "Respondido", cancelled: "Cancelado", closed: "Encerrado" };
const monthLabel = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" });

/** The local history filter also controls the counts and links of the surrounding tabs. */
export function PaymentTabs({ status, counts, monthCounts, purchaseIds = [] }: { status: string; counts: PaymentCounts; monthCounts: Record<string, PaymentCounts>; purchaseIds?: string[] }) {
  const searchParams = useSearchParams();
  const period = searchParams.get("periodo") ?? undefined;
  const month = isMonthPeriod(period) ? period : undefined;
  const scopedPurchase = searchParams.get("compra") ?? "";
  const purchase = purchaseIds.includes(scopedPurchase) ? scopedPurchase : undefined;
  const shown = month ? monthCounts[month] ?? { atraso: 0, aberto: 0, pagos: 0 } : counts;
  const tabs = [{ id: "atraso", label: "Em atraso", count: shown.atraso }, { id: "aberto", label: "A vencer", count: shown.aberto }, { id: "pagos", label: "Histórico", count: shown.pagos }];
  return <nav className="capp-segments" aria-label="Filtrar pagamentos">{tabs.map((tab) => <Link key={tab.id} href={`/cliente/pagamentos?status=${tab.id}${month ? `&periodo=${month}` : ""}${purchase ? `&compra=${encodeURIComponent(purchase)}` : ""}`} aria-current={status === tab.id ? "page" : undefined}>{tab.label}{!purchase && <span>{tab.count}</span>}</Link>)}</nav>;
}

/** Full payment history with period and purchase filters (filtering happens on the device). */
export function PaymentHistory({ payments, proofs = [], purchases, today }: { payments: Payment[]; proofs?: Proof[]; purchases: { id: string; product: string; description?: string }[]; today: string }) {
  const searchParams = useSearchParams();
  const period = validPaymentPeriod(searchParams.get("periodo") ?? undefined);
  const selectedSale = searchParams.get("compra");
  const sale = purchases.some((purchase) => purchase.id === selectedSale) ? selectedSale! : "all";
  const dated = [...payments.flatMap((item) => item.day ? [item.day] : []), ...proofs.map((item) => item.day)];
  const months = [...new Set([...dated.map((day) => day.slice(0, 7)), ...(isMonthPeriod(period) ? [period] : [])])].sort().reverse();
  const years = [...new Set([...dated.map((day) => day.slice(0, 4)), ...(/^[1-9]\d{3}$/.test(period) ? [period] : [])])].sort().reverse();
  const updateFilter = (nextPeriod: string, nextSale: string) => {
    const query = new URLSearchParams({ status: "pagos" });
    if (nextPeriod !== "all") query.set("periodo", nextPeriod);
    if (nextSale !== "all") query.set("compra", nextSale);
    window.history.replaceState(null, "", `${window.location.pathname}?${query}${window.location.hash}`);
  };
  const shown = payments.filter((item) => paymentInPeriod(item.day, period, today) && (sale === "all" || item.saleId === sale));
  const proofShown = proofs.filter((item) => paymentInPeriod(item.day, period, today) && (sale === "all" || item.saleId === sale));
  const total = shown.reduce((sum, item) => sum + Number(item.cents), 0);
  return <section className="capp-section">
    <div className="capp-section-head"><h2>Histórico de pagamentos</h2></div>
    <div className="capp-form">
      <label htmlFor="history-period">Período</label>
      <select id="history-period" value={period} onChange={(event) => updateFilter(event.target.value, sale)}>
        <option value="all">Todo o período</option>
        <option value="d30">Últimos 30 dias</option>
        <option value="d90">Últimos 90 dias</option>
        {months.map((month) => <option key={month} value={month}>{monthLabel.format(new Date(`${month}-15T12:00:00Z`))}</option>)}
        {years.map((year) => <option key={year} value={year}>{year}</option>)}
      </select>
      {(purchases.length > 1 || sale !== "all") && <>
        <label htmlFor="history-purchase">Compra</label>
        <select id="history-purchase" value={sale} onChange={(event) => updateFilter(period, event.target.value)}>
          <option value="all">Todas as compras</option>
          {purchases.map((purchase) => <option key={purchase.id} value={purchase.id}>{purchase.description ?? purchase.product}</option>)}
        </select>
      </>}
    </div>
    <p className="capp-muted">O período considera a data do pagamento ou a abertura do pedido de conferência.</p>
    <div className="capp-list-summary" role="status"><span>{shown.length} pagamento(s) · Total confirmado neste filtro</span><strong className="sensitive-value">{money(total)}</strong></div>
    {shown.length === 0 && <div className="capp-empty"><strong>Nenhum pagamento confirmado neste filtro</strong><small>Os recibos aparecem após o registro do pagamento.</small>{(sale !== "all" || period !== "all") && <button type="button" className="capp-button is-secondary" onClick={() => updateFilter("all", "all")}>Limpar filtros</button>}</div>}
    <div className="capp-list">{shown.map((item) => <div key={item.key} className="capp-row">
      <span className="capp-row-icon is-good"><CheckCircle2 size={18} aria-hidden /></span>
      <span className="capp-row-main"><strong>{item.label}</strong>
        <small>{item.product}{item.kind && <> · {PAYMENT_KIND[item.kind]}</>}</small>
        <small>{item.day ? <>Pago em <time dateTime={item.day}>{dayLong(item.day)}</time></> : "Data do pagamento não informada"}{item.dueOn && <> · Vencimento em <time dateTime={item.dueOn}>{dayLong(item.dueOn)}</time></>}</small>
        <a className="table-link capp-receipt-link action-control" href={`/api/cliente/documento?tipo=recibo&compra=${item.saleId}&${item.receipt}`} aria-label={`Baixar recibo de ${item.label}, ${item.product}`}><Receipt size={16} className="inline" aria-hidden /> Baixar recibo</a>
      </span>
      <strong className="sensitive-value">{money(item.cents)}</strong>
    </div>)}</div>
    {proofs.length > 0 && <section className="capp-finance-section" aria-labelledby="payment-proofs-title">
      <div className="capp-section-head"><h3 className="capp-form-title" id="payment-proofs-title">Conferência de comprovantes</h3></div>
      <p className="capp-muted">Acompanhe os pedidos no Atendimento. O recibo aparece após a confirmação do pagamento.</p>
      {proofShown.length === 0 ? <p className="capp-muted">Nenhum pedido de conferência neste filtro.</p> : <div className="capp-list">{proofShown.map((proof) => <Link className="capp-row" key={proof.key} href={proof.href}>
        <span className="capp-row-icon"><Receipt size={18} aria-hidden /></span>
        <span className="capp-row-main"><strong>{proof.product ?? "Pedido sem compra vinculada"}</strong><small>Pedido aberto em <time dateTime={proof.day}>{dayLong(proof.day)}</time>{proof.answeredDay && <> · Resposta em <time dateTime={proof.answeredDay}>{dayLong(proof.answeredDay)}</time></>}</small><small>Acompanhar no Atendimento</small></span>
        <span className="capp-pill is-info">{PROOF_STATUS[proof.status] ?? "Consultar pedido"}</span>
      </Link>)}</div>}
    </section>}
  </section>;
}
