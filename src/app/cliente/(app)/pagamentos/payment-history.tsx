"use client";

import { useSearchParams } from "next/navigation";
import { IntentLink as Link } from "@/components/intent-link";
import { CheckCircle2, Receipt } from "lucide-react";
import { dayLong, money } from "../format";
import { isMonthPeriod, paymentInPeriod, validPaymentPeriod } from "../payment-period";

type Payment = { key: string; day: string | null; label: string; saleId: string; product: string; cents: number; /** Receipt query (parcela=N, acordo=N, entrada=1). */ receipt: string };
export type PaymentCounts = { atraso: number; aberto: number; pagos: number };

/** The local history filter also controls the counts and links of the surrounding tabs. */
export function PaymentTabs({ status, counts, monthCounts }: { status: string; counts: PaymentCounts; monthCounts: Record<string, PaymentCounts> }) {
  const searchParams = useSearchParams();
  const period = searchParams.get("periodo") ?? undefined;
  const month = isMonthPeriod(period) ? period : undefined;
  const shown = month ? monthCounts[month] ?? { atraso: 0, aberto: 0, pagos: 0 } : counts;
  const tabs = [{ id: "atraso", label: "Em atraso", count: shown.atraso }, { id: "aberto", label: "A vencer", count: shown.aberto }, { id: "pagos", label: "Pagos", count: shown.pagos }];
  return <nav className="capp-segments" aria-label="Filtrar pagamentos">{tabs.map((tab) => <Link key={tab.id} href={`/cliente/pagamentos?status=${tab.id}${month ? `&periodo=${month}` : ""}`} aria-current={status === tab.id ? "page" : undefined}>{tab.label}<span>{tab.count}</span></Link>)}</nav>;
}

/** Full payment history with period and purchase filters (filtering happens on the device). */
export function PaymentHistory({ payments, purchases, today }: { payments: Payment[]; purchases: { id: string; product: string }[]; today: string }) {
  const searchParams = useSearchParams();
  const period = validPaymentPeriod(searchParams.get("periodo") ?? undefined);
  const selectedSale = searchParams.get("compra");
  const sale = purchases.some((purchase) => purchase.id === selectedSale) ? selectedSale! : "all";
  const months = [...new Set([...payments.flatMap((item) => item.day ? [item.day.slice(0, 7)] : []), ...(isMonthPeriod(period) ? [period] : [])])].sort().reverse();
  const years = [...new Set([...payments.flatMap((item) => item.day ? [item.day.slice(0, 4)] : []), ...(/^[1-9]\d{3}$/.test(period) ? [period] : [])])].sort().reverse();
  const updateFilter = (nextPeriod: string, nextSale: string) => {
    const query = new URLSearchParams({ status: "pagos" });
    if (nextPeriod !== "all") query.set("periodo", nextPeriod);
    if (nextSale !== "all") query.set("compra", nextSale);
    window.history.replaceState(null, "", `${window.location.pathname}?${query}${window.location.hash}`);
  };
  const shown = payments.filter((item) => paymentInPeriod(item.day, period, today) && (sale === "all" || item.saleId === sale));
  const total = shown.reduce((sum, item) => sum + Number(item.cents), 0);
  return <section className="capp-section">
    <div className="capp-section-head"><h2>Histórico de pagamentos</h2></div>
    <div className="capp-form">
      <label htmlFor="history-period">Período</label>
      <select id="history-period" value={period} onChange={(event) => updateFilter(event.target.value, sale)}>
        <option value="all">Todo o período</option>
        <option value="d30">Últimos 30 dias</option>
        <option value="d90">Últimos 90 dias</option>
        {months.map((month) => <option key={month} value={month}>{new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-15T12:00:00Z`))}</option>)}
        {years.map((year) => <option key={year} value={year}>{year}</option>)}
      </select>
      {purchases.length > 1 && <>
        <label htmlFor="history-purchase">Compra</label>
        <select id="history-purchase" value={sale} onChange={(event) => updateFilter(period, event.target.value)}>
          <option value="all">Todas as compras</option>
          {purchases.map((purchase) => <option key={purchase.id} value={purchase.id}>{purchase.product}</option>)}
        </select>
      </>}
    </div>
    <div className="capp-list-summary" role="status"><span>{shown.length} pagamento(s) · Total neste filtro</span><strong className="sensitive-value">{money(total)}</strong></div>
    {shown.length === 0 && <p className="capp-muted">Nenhum pagamento neste filtro.</p>}
    <div className="capp-list">{shown.map((item) => <div key={item.key} className="capp-row">
      <span className="capp-row-icon is-good"><CheckCircle2 size={18} aria-hidden /></span>
      <span className="capp-row-main"><strong>{item.label}</strong><small>{item.product} · {item.day ? dayLong(item.day) : "Data não informada"}</small><a className="table-link capp-receipt-link action-control" href={`/api/cliente/documento?tipo=recibo&compra=${item.saleId}&${item.receipt}`}><Receipt size={16} className="inline" aria-hidden /> Baixar recibo</a></span>
      <strong className="sensitive-value">{money(item.cents)}</strong>
    </div>)}</div>
  </section>;
}
