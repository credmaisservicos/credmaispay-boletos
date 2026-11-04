"use client";

import { useState } from "react";
import { CheckCircle2, Receipt } from "lucide-react";
import { dayLong, money } from "../format";

type Payment = { key: string; day: string; label: string; saleId: string; product: string; cents: number; /** Receipt query (parcela=N, acordo=N, entrada=1). */ receipt: string };

/** Full payment history with period and purchase filters (filtering happens on the device). */
export function PaymentHistory({ payments, purchases, today }: { payments: Payment[]; purchases: { id: string; product: string }[]; today: string }) {
  const [period, setPeriod] = useState("all");
  const [sale, setSale] = useState("all");
  const years = [...new Set(payments.map((item) => item.day.slice(0, 4)))].sort().reverse();
  const since = (days: number) => new Date(Date.parse(`${today}T12:00:00Z`) - days * 86_400_000).toISOString().slice(0, 10);
  const inPeriod = (day: string) => period === "all" ? true : period.startsWith("d") ? day >= since(Number(period.slice(1))) : day.startsWith(period);
  const shown = payments.filter((item) => inPeriod(item.day) && (sale === "all" || item.saleId === sale));
  const total = shown.reduce((sum, item) => sum + Number(item.cents), 0);
  return <section className="capp-section">
    <div className="capp-section-head"><h2>Histórico de pagamentos</h2></div>
    <div className="capp-form">
      <label htmlFor="history-period">Período</label>
      <select id="history-period" value={period} onChange={(event) => setPeriod(event.target.value)}>
        <option value="all">Todo o período</option>
        <option value="d30">Últimos 30 dias</option>
        <option value="d90">Últimos 90 dias</option>
        {years.map((year) => <option key={year} value={year}>{year}</option>)}
      </select>
      {purchases.length > 1 && <>
        <label htmlFor="history-purchase">Compra</label>
        <select id="history-purchase" value={sale} onChange={(event) => setSale(event.target.value)}>
          <option value="all">Todas as compras</option>
          {purchases.map((purchase) => <option key={purchase.id} value={purchase.id}>{purchase.product}</option>)}
        </select>
      </>}
    </div>
    <div className="capp-split" role="status"><span>{shown.length} pagamento(s)</span><strong>{money(total)}</strong></div>
    {shown.length === 0 && <p className="capp-muted">Nenhum pagamento neste filtro.</p>}
    <div className="capp-list">{shown.map((item) => <div key={item.key} className="capp-row">
      <span className="capp-row-icon is-good"><CheckCircle2 size={18} /></span>
      <span className="capp-row-main"><strong>{item.label}</strong><small>{item.product} · {dayLong(item.day)}</small><a className="table-link capp-receipt-link" href={`/api/cliente/documento?tipo=recibo&compra=${item.saleId}&${item.receipt}`}><Receipt size={12} className="inline" aria-hidden /> Recibo</a></span>
      <strong>{money(item.cents)}</strong>
    </div>)}</div>
  </section>;
}
