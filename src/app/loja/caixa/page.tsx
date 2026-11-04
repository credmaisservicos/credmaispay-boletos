import Link from "next/link";
import { ChevronLeft, ChevronRight, Download, Send, ShoppingBag, Wallet, XCircle } from "lucide-react";
import { PrintCarnetButton } from "@/components/billing/print-carnet-button";
import { ErrorNote, Metric } from "@/components/ui";
import { cashDay, PAID_METHOD_LABELS, sellerName, shiftDay, sumTotals, type DailyCash } from "@/lib/store/daily-cash";
import { requireStoreCan } from "@/lib/store/context";
import { formatCents, formatDay, todayInBrazil } from "@/lib/ui/labels";

/** Daily close: sales, money received by method, cancellations and payouts of one day, to check against the cash and the bank. */
export default async function StoreDailyCashPage({ searchParams }: { searchParams: Promise<{ dia?: string }> }) {
  const { client, storeId } = await requireStoreCan("financeiro");
  const day = cashDay((await searchParams).dia);
  const isToday = day === todayInBrazil();
  const { data, error } = await client.rpc("store_daily_cash", { p_store_id: storeId, p_day: day });
  const cash = data as DailyCash | null;
  const entries = sumTotals(cash?.entries ?? []);
  const installments = sumTotals(cash?.installments ?? []);
  const agreements = cash?.agreement_installments ?? { count: 0, amount_cents: 0 };
  const received = sumTotals([entries, installments, agreements]);
  const rows = [
    ...(cash?.entries ?? []).map((row) => ({ ...row, key: `e-${row.method}`, kind: "Entrada", method: PAID_METHOD_LABELS[row.method] })),
    ...(cash?.installments ?? []).map((row) => ({ ...row, key: `i-${row.method}`, kind: "Parcela", method: PAID_METHOD_LABELS[row.method] })),
    ...(Number(agreements.count) > 0 ? [{ ...agreements, key: "a", kind: "Parcela de acordo", method: "Todas as formas" }] : []),
  ];

  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Financeiro</p><h1>Caixa do dia</h1><p>{formatDay(day)}{isToday ? " (hoje, ainda em andamento)" : ""}. Confira com o dinheiro do caixa e o extrato do banco.</p></div>
      <div className="inline-actions no-print">
        <Link className="button-secondary" href={`/loja/caixa?dia=${shiftDay(day, -1)}`} aria-label="Dia anterior"><ChevronLeft size={14} /> Anterior</Link>
        {!isToday && <Link className="button-secondary" href={`/loja/caixa?dia=${shiftDay(day, 1)}`} aria-label="Próximo dia">Próximo <ChevronRight size={14} /></Link>}
        {day !== shiftDay(todayInBrazil(), -1) && <Link className="button-secondary" href={`/loja/caixa?dia=${shiftDay(todayInBrazil(), -1)}`}>Ontem</Link>}
        {!isToday && <Link className="button-secondary" href="/loja/caixa">Hoje</Link>}
        <form className="inline-actions" action="/loja/caixa"><label className="date-field"><span>Dia</span><input name="dia" type="date" defaultValue={day} max={todayInBrazil()} /></label><button className="button-secondary" type="submit">Ver</button></form>
        <a className="button-secondary" href={`/loja/caixa/exportar?dia=${day}`}><Download size={14} /> Exportar CSV</a>
        <PrintCarnetButton label="Imprimir" />
      </div></div>
    {(error || !cash) && <ErrorNote>Não foi possível calcular o caixa deste dia.</ErrorNote>}
    {cash && <>
      <section className="metric-grid" aria-label="Resumo do dia">
        <Metric label="Vendas" value={formatCents(Number(cash.sales.amount_cents))} note={`${cash.sales.count} venda(s) · entradas previstas ${formatCents(Number(cash.sales.entry_cents))}`} icon={<ShoppingBag size={16} />} />
        <Metric label="Recebido dos clientes" value={formatCents(received.amount_cents)} note={`${received.count} pagamento(s): entradas e parcelas`} icon={<Wallet size={16} />} />
        <Metric label="Cancelamentos" value={formatCents(Number(cash.cancellations.amount_cents))} note={`${cash.cancellations.count} venda(s) cancelada(s)`} icon={<XCircle size={16} />} accent={Number(cash.cancellations.count) > 0} />
        <Metric label="Repasses concluídos" value={formatCents(Number(cash.payouts_completed.amount_cents))} note={`${cash.payouts_completed.count} repasse(s) · ${cash.payouts_created.count} gerado(s) no dia (${formatCents(Number(cash.payouts_created.amount_cents))})`} icon={<Send size={16} />} href="/loja/repasses" />
      </section>

      <section className="panel mb-3">
        <div className="panel-header"><div><h2>Recebimentos por forma</h2><p>Pagamentos dos clientes registrados neste dia. A baixa manual é o pagamento que a CredMaisPay registrou à mão, fora do banco.</p></div></div>
        {rows.length === 0 ? <p className="empty-state">Nenhum recebimento neste dia.</p> : <div className="overflow-x-auto px-3 pb-3"><table className="data-table">
          <thead><tr><th>Tipo</th><th>Forma</th><th>Quantidade</th><th>Valor</th></tr></thead>
          <tbody>{rows.map((row) => <tr key={row.key}><td>{row.kind}</td><td>{row.method}</td><td>{row.count}</td><td>{formatCents(Number(row.amount_cents))}</td></tr>)}</tbody>
          <tfoot><tr><th colSpan={2}>Total</th><th>{received.count}</th><th>{formatCents(received.amount_cents)}</th></tr></tfoot>
        </table></div>}
      </section>

      <section className="panel mb-3">
        <div className="panel-header"><div><h2>Repasses para a loja</h2><p>Valor líquido, já descontada a comissão da CredMaisPay.</p></div></div>
        <div className="overflow-x-auto px-3 pb-3"><table className="data-table">
          <thead><tr><th>Situação</th><th>Quantidade</th><th>Valor</th></tr></thead>
          <tbody>
            <tr><td>Gerados no dia</td><td>{cash.payouts_created.count}</td><td>{formatCents(Number(cash.payouts_created.amount_cents))}</td></tr>
            <tr><td>Concluídos no dia</td><td>{cash.payouts_completed.count}</td><td>{formatCents(Number(cash.payouts_completed.amount_cents))}</td></tr>
          </tbody>
        </table></div>
      </section>

      <section className="panel">
        <div className="panel-header"><div><h2>Vendas por vendedor</h2><p>Por quem cadastrou a solicitação, como em Desempenho por vendedor.</p></div></div>
        {cash.sellers.length === 0 ? <p className="empty-state">Nenhuma venda neste dia.</p> : <div className="overflow-x-auto px-3 pb-3"><table className="data-table">
          <thead><tr><th>Vendedor</th><th>Vendas</th><th>Valor</th></tr></thead>
          <tbody>{cash.sellers.map((row, index) => <tr key={`${row.name}-${index}`}><td>{sellerName(row.name)}</td><td>{row.count}</td><td>{formatCents(Number(row.amount_cents))}</td></tr>)}</tbody>
        </table></div>}
      </section>
    </>}
    <p className="page-footnote">Vendas canceladas depois não entram em Vendas. Pagamentos por baixa manual contam no dia informado como data do pagamento.</p>
  </div>;
}
