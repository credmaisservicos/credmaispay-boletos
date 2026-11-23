import Link from "next/link";
import { ChevronLeft, ChevronRight, Download, Send, ShoppingBag, Wallet, XCircle } from "lucide-react";
import { PrintCarnetButton } from "@/components/billing/print-carnet-button";
import { ErrorNote } from "@/components/ui";
import { cashDay, PAID_METHOD_LABELS, RETAIL_METHOD_LABELS, sellerName, shiftDay, sumTotals, type DailyCash } from "@/lib/store/daily-cash";
import { requireStoreCan } from "@/lib/store/context";
import { formatCents, formatDay, todayInBrazil } from "@/lib/ui/labels";
import { ActionMenu } from "@/components/action-menu";
import "./caixa.css";
import "@/components/store/store-extras.css";
import { StoreCrumb } from "@/components/store/store-crumb";
import { MoneyHint } from "@/components/store/money-hint";

/** Daily close: sales, money received by method, cancellations and payouts of one day, to check against the cash and the bank. */
export default async function StoreDailyCashPage({ searchParams }: { searchParams: Promise<{ dia?: string }> }) {
  const { client, storeId, membership } = await requireStoreCan("financeiro");
  const requested = (await searchParams).dia;
  const day = cashDay(requested);
  const isToday = day === todayInBrazil();
  const { data, error } = await client.rpc("store_daily_cash", { p_store_id: storeId, p_day: day });
  const cash = data as DailyCash | null;
  const entries = sumTotals(cash?.entries ?? []);
  const installments = sumTotals(cash?.installments ?? []);
  const agreements = cash?.agreement_installments ?? { count: 0, amount_cents: 0 };
  const retailSales = cash?.retail_sales ?? { count: 0, amount_cents: 0, methods: [] };
  const received = sumTotals([entries, installments, agreements]);
  const rows = [
    ...(cash?.entries ?? []).map((row) => ({ ...row, key: `e-${row.method}`, kind: "Entrada", method: PAID_METHOD_LABELS[row.method] })),
    ...(cash?.installments ?? []).map((row) => ({ ...row, key: `i-${row.method}`, kind: "Parcela", method: PAID_METHOD_LABELS[row.method] })),
    ...(Number(agreements.count) > 0 ? [{ ...agreements, key: "a", kind: "Parcela de acordo", method: "Todas as formas" }] : []),
  ];

  const sellers = [...(cash?.sellers ?? [])].sort((a, b) => Number(b.amount_cents) - Number(a.amount_cents) || sellerName(a.name).localeCompare(sellerName(b.name), "pt-BR"));
  const maxRow = Math.max(1, ...rows.map((row) => Number(row.amount_cents)));
  const maxSeller = Math.max(1, ...sellers.map((row) => Number(row.amount_cents)));
  return <div className="page-content store-list-page store-daily-cash ob-page cx-page">
    <header className="ob-hello om-rise"><div><StoreCrumb parent="Recebimentos" href="/loja/repasses">Movimento de {formatDay(day)}{isToday ? " · hoje, ainda em andamento" : ""}</StoreCrumb><h1>{isToday && <span className="om-live cx-live" aria-hidden />}Movimento do dia</h1><p>Vendas, pagamentos, cancelamentos e antecipações de um dia, para conferir com o caixa e o banco.</p></div>
      <div className="ob-acts no-print">{!error && cash && <ActionMenu label="Exportar" title={`Exportar o caixa de ${formatDay(day)}`}><a className="button-secondary" href={`/loja/caixa/exportar?dia=${day}`}><Download size={16} aria-hidden="true" /> Planilha CSV deste dia</a><PrintCarnetButton label="Imprimir fechamento ou salvar PDF" /></ActionMenu>}</div></header>
    {requested && requested !== day && <div className="info-banner" role="status">A data informada é inválida ou está no futuro. Mostrando hoje, {formatDay(day)}.</div>}
    <section className="ob-card cx-picker no-print om-rise" aria-label="Escolher dia do caixa">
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
      <nav className="ob-chips no-print" aria-label="Seções do caixa"><Link className="ob-chip" href="#recebimentos">Recebimentos</Link><Link className="ob-chip" href="#vendas-loja">Vendas pagas pela loja</Link><Link className="ob-chip" href="#repasses">Antecipações</Link><Link className="ob-chip" href="#vendedores">Vendedores</Link></nav>
      <div className="cx-desk">
      <div className="cx-main">
      <section className="ob-card cx-total om-rise" aria-label="Total recebido no dia"><div className="st-hint-row"><h2>Pago pelos clientes à CredMaisPay</h2><MoneyHint term="Pago pelos clientes à CredMaisPay">Entradas e parcelas que os clientes pagaram neste dia, em qualquer forma de pagamento. Esse dinheiro vai para a CredMaisPay, não para o caixa da loja; a parte da loja chega como antecipação.</MoneyHint></div><strong key={day} className="cx-big sv-swap">{formatCents(received.amount_cents)}</strong><p>{received.count} pagamento(s) em {formatDay(day)}. Extrato abaixo, em ordem de leitura do caixa.</p></section>
      <section className="cash-slip cx-slip om-rise" aria-label="Resumo do dia">
        <header><strong>Fechamento do dia · crediário</strong><span>{formatDay(day)}{isToday ? " · parcial" : ""}</span></header>
        <dl className="om-stagger">
          <div><dt><ShoppingBag size={14} aria-hidden /> Vendas ({cash.sales.count})</dt><dd>{formatCents(Number(cash.sales.amount_cents))}</dd></div>
          <div className="is-sub"><dt>Entradas previstas</dt><dd>{formatCents(Number(cash.sales.entry_cents))}</dd></div>
          <div><dt><Wallet size={14} aria-hidden /> Pago pelos clientes à CredMaisPay ({received.count})</dt><dd>{formatCents(received.amount_cents)}</dd></div>
          <div className={Number(cash.cancellations.count) > 0 ? "is-bad" : undefined}><dt><XCircle size={14} aria-hidden /> Cancelamentos ({cash.cancellations.count})</dt><dd>{Number(cash.cancellations.amount_cents) > 0 ? "− " : ""}{formatCents(Number(cash.cancellations.amount_cents))}</dd></div>
          <div className="is-total"><dt><Send size={14} aria-hidden /> Antecipações concluídas ({cash.payouts_completed.count})</dt><dd>{formatCents(Number(cash.payouts_completed.amount_cents))}</dd></div>
          <div className="is-sub"><dt>Geradas no dia ({cash.payouts_created.count})</dt><dd>{formatCents(Number(cash.payouts_created.amount_cents))}</dd></div>
        </dl>
        {/* Printed close: lines to sign when the counter checks the day against the cash and the bank. */}
        <div className="cx-sign" aria-hidden="true"><span>Conferido por</span><span>Assinatura</span></div>
        <div className="cx-close no-print"><PrintCarnetButton label={isToday ? "Imprimir resumo parcial" : "Imprimir fechamento"} /><small>{isToday ? "Os números de hoje ainda podem mudar. A impressão registra os valores mostrados agora." : "Sai só o resumo, com espaço para conferência e assinatura."}</small></div>
      </section>
      <p className="page-footnote">Recebimentos são pagamentos dos clientes registrados pela CredMaisPay; antecipações são os valores líquidos da loja. Nenhum dos dois é o dinheiro do caixa físico.{isToday && " Os números de hoje ainda podem mudar."}</p>
      </div>

      <div className="cx-side">
      <section className="ob-card om-rise" id="recebimentos">
        <div className="ob-head"><div><h2>Recebimentos por forma</h2><p>Pagamentos dos clientes registrados neste dia. A baixa manual é o pagamento que a CredMaisPay registrou à mão, fora do banco.</p></div></div>
        {rows.length === 0 ? <p className="ob-ghost">Nenhum recebimento registrado em {formatDay(day)}. Pix, boleto e baixas do dia aparecem aqui por forma.</p> : <><ul className="cx-bars om-stagger" aria-label="Recebimentos por tipo e forma">{rows.map((row) => <li key={row.key}>
          <span className="cx-bar-top"><span>{row.kind} · {row.method ?? "Sem forma registrada"}</span><strong>{formatCents(Number(row.amount_cents))}</strong></span>
          <span className="cx-track" aria-hidden><i className="om-grow" style={{ width: `${Math.round(Number(row.amount_cents) / maxRow * 100)}%` }} /></span>
          <small>{row.count} pagamento(s)</small>
        </li>)}</ul><p className="store-result-summary">Total recebido: <strong>{formatCents(received.amount_cents)}</strong> · {received.count} pagamento(s).</p></>}
      </section>

      <section className="ob-card om-rise" id="vendas-loja">
        <div className="ob-head"><div><h2>Vendas pagas pela loja</h2><p>Dinheiro, Pix e cartões já recebidos no balcão. Não entram nos recebimentos do crediário nem nos repasses.</p></div></div>
        {retailSales.methods.length === 0 ? <p className="ob-ghost">Nenhuma venda paga pela loja em {formatDay(day)}.</p> : <>
          <ul className="cx-bars om-stagger" aria-label="Vendas pagas pela loja por forma de pagamento">{retailSales.methods.map(row => <li key={row.method}>
            <span className="cx-bar-top"><span>{RETAIL_METHOD_LABELS[row.method]}</span><strong>{formatCents(Number(row.amount_cents))}</strong></span>
            <span className="cx-track" aria-hidden><i className="om-grow" style={{ width: `${Math.round(Number(row.amount_cents) / Math.max(1, Number(retailSales.amount_cents)) * 100)}%` }} /></span>
            <small>{row.count} venda(s)</small>
          </li>)}</ul>
          <p className="store-result-summary">Total anotado: <strong>{formatCents(Number(retailSales.amount_cents))}</strong> · {retailSales.count} venda(s).</p>
        </>}
        <div className="inline-actions store-dashboard-shortcuts"><Link className="button-secondary" href="/loja/vendas-pagas">Ver vendas e registrar outra</Link></div>
      </section>

      <section className="ob-card om-rise" id="repasses">
        <div className="ob-head"><div><h2>Antecipações para a loja</h2><p>Valor líquido, já descontada a comissão da CredMaisPay.</p></div></div>
        <div className="overflow-x-auto"><table className="data-table store-cards">
          <thead><tr><th>Situação</th><th>Quantidade</th><th>Valor</th></tr></thead>
          <tbody>
            <tr><td data-label="Situação">Gerados no dia</td><td data-label="Quantidade">{cash.payouts_created.count}</td><td data-label="Valor">{formatCents(Number(cash.payouts_created.amount_cents))}</td></tr>
            <tr><td data-label="Situação">Concluídos no dia</td><td data-label="Quantidade">{cash.payouts_completed.count}</td><td data-label="Valor">{formatCents(Number(cash.payouts_completed.amount_cents))}</td></tr>
          </tbody>
        </table></div>
        <div className="inline-actions store-dashboard-shortcuts"><Link className="button-secondary" href={`/loja/repasses?de=${day}&ate=${day}`}>Ver gerados neste dia</Link><Link className="button-secondary" href="/loja/repasses?filtro=concluidos">Ver todos os concluídos</Link></div>
      </section>

      <section className="ob-card om-rise" id="vendedores">
        <div className="ob-head"><div><h2>Vendas por vendedor</h2><p>Por quem cadastrou a solicitação, como em Desempenho por vendedor.</p></div></div>
        {sellers.length === 0 ? <p className="ob-ghost">Nenhuma venda registrada em {formatDay(day)}. Consulte outro dia no seletor acima.</p> : <ol className="cx-bars om-stagger" aria-label="Vendas por vendedor">{sellers.map((row, index) => <li key={`${row.name}-${index}`}>
          <span className="cx-bar-top"><span>{sellerName(row.name)}</span><strong>{formatCents(Number(row.amount_cents))}</strong></span>
          <span className="cx-track" aria-hidden><i className="om-grow" style={{ width: `${Math.round(Number(row.amount_cents) / maxSeller * 100)}%` }} /></span>
          <small>{row.count} venda(s)</small>
        </li>)}</ol>}
        {membership.role === "store_admin" && <div className="inline-actions store-dashboard-shortcuts"><Link className="button-secondary" href="/loja/desempenho">Ver desempenho</Link></div>}
      </section>
      </div>
      </div>
    </>}
    <p className="page-footnote">Vendas canceladas depois não entram em Vendas. Pagamentos por baixa manual contam no dia informado como data do pagamento.</p>
  </div>;
}
