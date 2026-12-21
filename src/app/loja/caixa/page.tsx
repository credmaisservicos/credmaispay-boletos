import Link from "next/link";
import { ChevronLeft, ChevronRight, Download, Send, ShoppingBag, Wallet, XCircle } from "lucide-react";
import { PrintCarnetButton } from "@/components/billing/print-carnet-button";
import { ErrorNote } from "@/components/ui";
import { cashDay, PAID_METHOD_LABELS, RETAIL_METHOD_LABELS, sellerName, shiftDay, sumTotals, type DailyCash } from "@/lib/store/daily-cash";
import { requireStoreCan } from "@/lib/store/context";
import { storeCan } from "@/lib/store/permissions";
import { formatCents, formatDay, todayInBrazil } from "@/lib/ui/labels";
import { FinanceHeading, FinanceSummary } from "@/components/finance-workspace";
import "./caixa.css";
import "@/components/store/store-extras.css";

/** Daily close: sales, money received by method, cancellations and payouts of one day, to check against the cash and the bank. */
export default async function StoreDailyCashPage({ searchParams }: { searchParams: Promise<{ dia?: string }> }) {
  const { client, storeId, storeName, membership, unit } = await requireStoreCan("caixa_ler");
  const requested = (await searchParams).dia;
  const day = cashDay(requested);
  const isToday = day === todayInBrazil();
  const { data, error } = await client.rpc("store_daily_cash", { p_store_id: storeId, p_day: day });
  const result = data as DailyCash | null;
  const canReadPayouts = storeCan(membership, "repasses_ler");
  const cash = !error && result?.sales && result.cancellations
    && (!canReadPayouts || (result.payouts_created && result.payouts_completed)) ? result : null;
  const entries = Array.isArray(cash?.entries) ? cash.entries : null;
  const installments = Array.isArray(cash?.installments) ? cash.installments : null;
  const agreements = cash?.agreement_installments;
  const retailSales = Array.isArray(cash?.retail_sales?.methods) ? cash.retail_sales : null;
  const received = entries && installments && agreements ? sumTotals([...entries, ...installments, agreements]) : null;
  const rows = [
    ...(entries ?? []).map((row) => ({ ...row, key: `e-${row.method}`, kind: "Entrada", method: PAID_METHOD_LABELS[row.method] })),
    ...(installments ?? []).map((row) => ({ ...row, key: `i-${row.method}`, kind: "Parcela", method: PAID_METHOD_LABELS[row.method] })),
    ...(agreements && Number(agreements.count) > 0 ? [{ ...agreements, key: "a", kind: "Parcela de acordo", method: "Todas as formas" }] : []),
  ];

  const sellerRows = Array.isArray(cash?.sellers) ? cash.sellers : null;
  const sellers = [...(sellerRows ?? [])].sort((a, b) => Number(b.amount_cents) - Number(a.amount_cents) || sellerName(a.name).localeCompare(sellerName(b.name), "pt-BR"));
  const maxRow = Math.max(1, ...rows.map((row) => Number(row.amount_cents)));
  const maxSeller = Math.max(1, ...sellers.map((row) => Number(row.amount_cents)));
  const canExport = cash && received && retailSales && sellerRows && storeCan(membership, "financeiro_exportar");
  return <div className="chronicle-page finance-module store-list-page store-daily-cash cx-page">
    <div className="no-print"><FinanceHeading chronicle title="Movimento do dia" backHref={`/loja/financeiro?dia=${day}`} description={`${storeName} · ${formatDay(day)}${isToday ? " · hoje, consulta parcial" : " · horário de Brasília"}`}>
      <Link className="button-primary" href="/loja/caixa/operacao">Caixa em dinheiro</Link>
      {canExport && <a className="button-secondary" href={`/loja/caixa/exportar?${new URLSearchParams({ dia: day, unidade: storeId })}`}><Download size={16} aria-hidden="true" /> Exportar CSV do dia</a>}
      {cash && <PrintCarnetButton label={isToday || !canExport ? "Imprimir resumo parcial" : "Imprimir fechamento"} />}
      {unit.multi && membership.role === "store_admin" && <Link className="button-secondary" href={`/unidades/resumo?${new URLSearchParams({ unidade: storeId, de: day, ate: day })}`}>Resumo das unidades neste dia</Link>}
    </FinanceHeading></div>
    {requested && requested !== day && <div className="info-banner" role="status">A data informada é inválida ou está no futuro. Mostrando hoje, {formatDay(day)}.</div>}
    <section className="chronicle-widget cx-picker no-print om-rise" aria-label="Escolher dia do caixa">
      <h2 className="screen-reader-only">Dia consultado</h2>
      <div className="cash-day-bar">
        <Link className="icon-action" href={`/loja/caixa?dia=${shiftDay(day, -1)}`} aria-label="Dia anterior" title="Dia anterior"><ChevronLeft size={17} aria-hidden /></Link>
        <form className="search-form" method="get" action="/loja/caixa"><label className="store-filter-field" htmlFor="cash-day"><span className="screen-reader-only">Dia (horário de Brasília)</span><input id="cash-day" name="dia" type="date" required defaultValue={day} max={todayInBrazil()} /></label><button className="button-secondary" type="submit">Consultar</button></form>
        {!isToday && <Link className="icon-action" href={`/loja/caixa?dia=${shiftDay(day, 1)}`} aria-label="Próximo dia" title="Próximo dia"><ChevronRight size={17} aria-hidden /></Link>}
        <nav className="ob-chips" aria-label="Atalhos de dia">
          {day !== shiftDay(todayInBrazil(), -1) && <Link className="ob-chip" href={`/loja/caixa?dia=${shiftDay(todayInBrazil(), -1)}`}>Ontem</Link>}
          {!isToday && <Link className="ob-chip" href="/loja/caixa">Hoje</Link>}
        </nav>
      </div>
    </section>
    {(error || !cash) && <ErrorNote retry>Não foi possível calcular o caixa deste dia. Exportação e impressão ficam disponíveis quando os valores carregarem.</ErrorNote>}
    {!error && cash && <>
      <div className="no-print"><FinanceSummary label="Conferência do dia" metrics={[
        { label: "Recebido no balcão", value: retailSales ? formatCents(Number(retailSales.amount_cents)) : "—", detail: retailSales ? `${retailSales.count} venda(s) pagas diretamente à loja` : "Valores do balcão indisponíveis", href: "#vendas-loja" },
        ...(canReadPayouts ? [{ label: "Caiu na sua conta (antecipações)", value: formatCents(Number(cash.payouts_completed.amount_cents)), detail: `${cash.payouts_completed.count} envio(s) concluído(s) no dia`, href: `/loja/repasses?credito=${day}#credito` }] : []),
        { label: "Pago pelos clientes (parcelas e entradas)", value: received ? formatCents(received.amount_cents) : "—", detail: received ? `${received.count} pagamento(s) de clientes no crediário` : "Pagamentos indisponíveis", href: "#recebimentos" },
      ]} /></div>
      <div className="cx-desk">
      <div className="cx-main">
      <section id="conferencia" tabIndex={-1} className="cash-slip cx-slip om-rise" aria-label="Resumo do dia">
        <header><strong>Conferência do dia</strong><span>{formatDay(day)}{isToday || !canExport ? " · parcial" : ""}</span></header>
        <dl className="om-stagger">
          <div><dt><Wallet size={14} aria-hidden /> Recebido no balcão{retailSales ? ` (${retailSales.count})` : ""}</dt><dd>{retailSales ? formatCents(Number(retailSales.amount_cents)) : "Indisponível"}</dd></div>
          <div><dt><ShoppingBag size={14} aria-hidden /> Vendas no crediário ({cash.sales.count})</dt><dd>{formatCents(Number(cash.sales.amount_cents))}</dd></div>
          <div className="is-sub"><dt>Entradas previstas</dt><dd>{formatCents(Number(cash.sales.entry_cents))}</dd></div>
          <div><dt><Wallet size={14} aria-hidden /> Pago pelos clientes{received ? ` (${received.count})` : ""}</dt><dd>{received ? formatCents(received.amount_cents) : "Indisponível"}</dd></div>
          <div className={Number(cash.cancellations.count) > 0 ? "is-bad" : undefined}><dt><XCircle size={14} aria-hidden /> Cancelamentos ({cash.cancellations.count})</dt><dd>{Number(cash.cancellations.amount_cents) > 0 ? "− " : ""}{formatCents(Number(cash.cancellations.amount_cents))}</dd></div>
          {canReadPayouts && <><div className="is-total"><dt><Send size={14} aria-hidden /> Caiu na sua conta ({cash.payouts_completed.count})</dt><dd>{formatCents(Number(cash.payouts_completed.amount_cents))}</dd></div>
          <div className="is-sub"><dt>Antecipações geradas no dia ({cash.payouts_created.count})</dt><dd>{formatCents(Number(cash.payouts_created.amount_cents))}</dd></div></>}
        </dl>
        {/* Printed close: lines to sign when the counter checks the day against the cash and the bank. */}
        <div className="cx-sign" aria-hidden="true"><span>Conferido por</span><span>Assinatura</span></div>
      </section>
      <p className="page-footnote">Confira o balcão pelos meios de pagamento da loja e as antecipações pelo extrato bancário.{isToday && " Os números de hoje podem mudar."}</p>
      </div>

      <div className="cx-side">
      <section className="chronicle-widget om-rise" id="vendas-loja">
        <div className="chronicle-widget-header"><div><h2>Recebido no balcão por forma</h2><p>Dinheiro, Pix e cartões de vendas registradas como pagas à loja.</p></div></div>
        {!retailSales ? <ErrorNote retry>Não foi possível conferir as vendas pagas diretamente à loja.</ErrorNote> : retailSales.methods.length === 0 ? <p className="ob-ghost">Nenhuma venda paga pela loja em {formatDay(day)}.</p> : <>
          <ul className="cx-bars om-stagger" aria-label="Vendas pagas pela loja por forma de pagamento">{retailSales.methods.map(row => <li key={row.method}>
            <span className="cx-bar-top"><span>{RETAIL_METHOD_LABELS[row.method]}</span><strong>{formatCents(Number(row.amount_cents))}</strong></span>
            <span className="cx-track" aria-hidden><i className="om-grow" style={{ width: `${Math.round(Number(row.amount_cents) / Math.max(1, Number(retailSales.amount_cents)) * 100)}%` }} /></span>
            <small>{row.count} venda(s)</small>
          </li>)}</ul>
          <p className="store-result-summary">Total anotado: <strong>{formatCents(Number(retailSales.amount_cents))}</strong> · {retailSales.count} venda(s).</p>
        </>}
        {(storeCan(membership, "caixa_lancar") || storeCan(membership, "propostas_ler")) && <div className="inline-actions store-dashboard-shortcuts"><Link className="button-secondary" href={`/loja/vendas-pagas?de=${day}&ate=${day}#historico`}>Ver vendas pagas deste dia</Link></div>}
      </section>

      {canReadPayouts && <section className="chronicle-widget om-rise" id="repasses">
        <div className="chronicle-widget-header"><div><h2>Antecipações do dia</h2><p>O que a CredCompras paga à loja, já sem a comissão.</p></div></div>
        <div className="overflow-x-auto"><table className="data-table store-cards">
          <thead><tr><th>Situação</th><th>Quantidade</th><th>Valor</th></tr></thead>
          <tbody>
            <tr><td data-label="Situação">Gerados no dia</td><td data-label="Quantidade">{cash.payouts_created.count}</td><td data-label="Valor">{formatCents(Number(cash.payouts_created.amount_cents))}</td></tr>
            <tr><td data-label="Situação">Concluídos no dia</td><td data-label="Quantidade">{cash.payouts_completed.count}</td><td data-label="Valor">{formatCents(Number(cash.payouts_completed.amount_cents))}</td></tr>
          </tbody>
        </table></div>
        <div className="inline-actions store-dashboard-shortcuts"><Link className="button-secondary" href={`/loja/repasses?${new URLSearchParams({ de: day, ate: day, voltarDia: day })}#extrato`}>Ver geradas neste dia</Link><Link className="button-secondary" href={`/loja/repasses?credito=${day}#credito`}>Ver creditadas neste dia</Link></div>
      </section>}

      <section className="chronicle-widget om-rise" id="recebimentos">
        <div className="chronicle-widget-header"><div><h2>Pago pelos clientes, por forma de pagamento</h2><p>Entradas e parcelas do crediário registradas neste dia. A baixa manual identifica registro pela CredCompras fora do banco.</p></div></div>
        {!received ? <ErrorNote retry>Não foi possível confirmar todos os pagamentos deste dia.</ErrorNote> : rows.length === 0 ? <p className="ob-ghost">Nenhum recebimento registrado em {formatDay(day)}. Pix, boleto e baixas do dia aparecem aqui por forma.</p> : <><ul className="cx-bars om-stagger" aria-label="Recebimentos por tipo e forma">{rows.map((row) => <li key={row.key}>
          <span className="cx-bar-top"><span>{row.kind} · {row.method ?? "Sem forma registrada"}</span><strong>{formatCents(Number(row.amount_cents))}</strong></span>
          <span className="cx-track" aria-hidden><i className="om-grow" style={{ width: `${Math.round(Number(row.amount_cents) / maxRow * 100)}%` }} /></span>
          <small>{row.count} pagamento(s)</small>
        </li>)}</ul><p className="store-result-summary">Total recebido: <strong>{formatCents(received.amount_cents)}</strong> · {received.count} pagamento(s).</p></>}
      </section>

      <section className="chronicle-widget om-rise" id="vendedores">
        <details><summary className="disclosure-button">Vendas por vendedor</summary>
        <p className="ob-quiet">Vendas agrupadas por quem cadastrou a solicitação.</p>
        {!sellerRows ? <ErrorNote retry>Não foi possível consultar as vendas por vendedor.</ErrorNote> : sellers.length === 0 ? <p className="ob-ghost">Nenhuma venda registrada em {formatDay(day)}. Consulte outro dia no seletor acima.</p> : <ol className="cx-bars om-stagger" aria-label="Vendas por vendedor">{sellers.map((row, index) => <li key={`${row.name}-${index}`}>
          <span className="cx-bar-top"><span>{sellerName(row.name)}</span><strong>{formatCents(Number(row.amount_cents))}</strong></span>
          <span className="cx-track" aria-hidden><i className="om-grow" style={{ width: `${Math.round(Number(row.amount_cents) / maxSeller * 100)}%` }} /></span>
          <small>{row.count} venda(s)</small>
        </li>)}</ol>}
        </details>
      </section>
      </div>
      </div>
    </>}
    <p className="page-footnote">Vendas canceladas depois não entram em Vendas. Pagamentos por baixa manual contam no dia informado como data do pagamento.</p>
  </div>;
}
