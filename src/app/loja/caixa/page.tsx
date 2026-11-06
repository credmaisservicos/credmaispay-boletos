import Link from "next/link";
import { ChevronLeft, ChevronRight, Download, Send, ShoppingBag, Wallet, XCircle } from "lucide-react";
import { PrintCarnetButton } from "@/components/billing/print-carnet-button";
import { ErrorNote, Metric } from "@/components/ui";
import { cashDay, PAID_METHOD_LABELS, sellerName, shiftDay, sumTotals, type DailyCash } from "@/lib/store/daily-cash";
import { requireStoreCan } from "@/lib/store/context";
import { formatCents, formatDay, todayInBrazil } from "@/lib/ui/labels";
import { ActionMenu } from "@/components/action-menu";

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
  const received = sumTotals([entries, installments, agreements]);
  const rows = [
    ...(cash?.entries ?? []).map((row) => ({ ...row, key: `e-${row.method}`, kind: "Entrada", method: PAID_METHOD_LABELS[row.method] })),
    ...(cash?.installments ?? []).map((row) => ({ ...row, key: `i-${row.method}`, kind: "Parcela", method: PAID_METHOD_LABELS[row.method] })),
    ...(Number(agreements.count) > 0 ? [{ ...agreements, key: "a", kind: "Parcela de acordo", method: "Todas as formas" }] : []),
  ];

  const sellers = [...(cash?.sellers ?? [])].sort((a, b) => Number(b.amount_cents) - Number(a.amount_cents) || sellerName(a.name).localeCompare(sellerName(b.name), "pt-BR"));
  return <div className="page-content store-list-page store-daily-cash">
    <div className="page-heading"><div><p className="eyebrow">Financeiro</p><h1>Caixa do dia</h1><p>{formatDay(day)}{isToday ? " · hoje, ainda em andamento" : ""}. Movimentações do crediário registradas nesta data.</p></div>
      <div className="inline-actions no-print">{!error && cash && <ActionMenu label="Exportar ou imprimir" title={`Caixa de ${formatDay(day)}`}><a className="button-secondary" href={`/loja/caixa/exportar?dia=${day}`}><Download size={16} aria-hidden="true" /> Baixar CSV deste dia</a><PrintCarnetButton label="Imprimir caixa" /></ActionMenu>}<Link className="button-secondary" href="/loja/recebiveis">Ver recebíveis</Link></div></div>
    {requested && requested !== day && <div className="info-banner" role="status">A data informada é inválida ou está no futuro. Mostrando hoje, {formatDay(day)}.</div>}
    <section className="panel no-print" aria-label="Escolher dia do caixa">
      <div className="panel-header"><div><h2>Dia consultado</h2><p>Selecione uma data até hoje. A referência é o horário de Brasília.</p></div></div>
      <form className="search-form" method="get" action="/loja/caixa"><label className="store-filter-field" htmlFor="cash-day">Dia<input id="cash-day" name="dia" type="date" required defaultValue={day} max={todayInBrazil()} /></label><button className="button-primary" type="submit">Consultar dia</button></form>
      <nav className="inline-actions store-dashboard-shortcuts" aria-label="Navegar entre dias">
        <Link className="button-secondary" href={`/loja/caixa?dia=${shiftDay(day, -1)}`} aria-label="Dia anterior"><ChevronLeft size={14} /> Anterior</Link>
        {!isToday && <Link className="button-secondary" href={`/loja/caixa?dia=${shiftDay(day, 1)}`} aria-label="Próximo dia">Próximo <ChevronRight size={14} /></Link>}
        {day !== shiftDay(todayInBrazil(), -1) && <Link className="button-secondary" href={`/loja/caixa?dia=${shiftDay(todayInBrazil(), -1)}`}>Ontem</Link>}
        {!isToday && <Link className="button-secondary" href="/loja/caixa">Hoje</Link>}
      </nav>
    </section>
    {(error || !cash) && <ErrorNote retry>Não foi possível calcular o caixa deste dia. Exportação e impressão ficam disponíveis quando os valores carregarem.</ErrorNote>}
    {!error && cash && <>
      <div className="info-banner">Recebimentos são pagamentos dos clientes registrados pela CredMaisPay. Repasses são os valores líquidos destinados à loja. Os totais não representam o mesmo dinheiro disponível no caixa.{isToday && " Os números de hoje ainda podem mudar."}</div>
      <nav className="inline-actions no-print" aria-label="Seções do caixa"><Link className="button-secondary" href="#recebimentos">Recebimentos</Link><Link className="button-secondary" href="#repasses">Repasses</Link><Link className="button-secondary" href="#vendedores">Vendedores</Link></nav>
      <section className="metric-grid" aria-label="Resumo do dia">
        <Metric label="Vendas" value={formatCents(Number(cash.sales.amount_cents))} note={`${cash.sales.count} venda(s) · entradas previstas ${formatCents(Number(cash.sales.entry_cents))}`} icon={<ShoppingBag size={16} />} />
        <Metric label="Recebido dos clientes" value={formatCents(received.amount_cents)} note={`${received.count} pagamento(s): entradas e parcelas`} icon={<Wallet size={16} />} />
        <Metric label="Cancelamentos" value={formatCents(Number(cash.cancellations.amount_cents))} note={`${cash.cancellations.count} venda(s) cancelada(s)`} icon={<XCircle size={16} />} accent={Number(cash.cancellations.count) > 0} />
        <Metric label="Repasses concluídos" value={formatCents(Number(cash.payouts_completed.amount_cents))} note={`${cash.payouts_completed.count} repasse(s) · ${cash.payouts_created.count} gerado(s) no dia (${formatCents(Number(cash.payouts_created.amount_cents))})`} icon={<Send size={16} />} href="/loja/repasses" />
      </section>

      <section className="panel" id="recebimentos">
        <div className="panel-header"><div><h2>Recebimentos por forma</h2><p>Pagamentos dos clientes registrados neste dia. A baixa manual é o pagamento que a CredMaisPay registrou à mão, fora do banco.</p></div></div>
        {rows.length === 0 ? <p className="empty-state">Nenhum recebimento registrado em {formatDay(day)}.</p> : <><div className="overflow-x-auto px-3 pb-3"><table className="data-table store-cards">
          <thead><tr><th>Tipo</th><th>Forma</th><th>Quantidade</th><th>Valor</th></tr></thead>
          <tbody>{rows.map((row) => <tr key={row.key}><td data-label="Tipo">{row.kind}</td><td data-label="Forma">{row.method ?? "Sem forma registrada"}</td><td data-label="Quantidade">{row.count}</td><td data-label="Valor">{formatCents(Number(row.amount_cents))}</td></tr>)}</tbody>
        </table></div><p className="store-result-summary">Total recebido: <strong>{formatCents(received.amount_cents)}</strong> · {received.count} pagamento(s).</p></>}
      </section>

      <section className="panel" id="repasses">
        <div className="panel-header"><div><h2>Repasses para a loja</h2><p>Valor líquido, já descontada a comissão da CredMaisPay.</p></div></div>
        <div className="overflow-x-auto px-3 pb-3"><table className="data-table store-cards">
          <thead><tr><th>Situação</th><th>Quantidade</th><th>Valor</th></tr></thead>
          <tbody>
            <tr><td data-label="Situação">Gerados no dia</td><td data-label="Quantidade">{cash.payouts_created.count}</td><td data-label="Valor">{formatCents(Number(cash.payouts_created.amount_cents))}</td></tr>
            <tr><td data-label="Situação">Concluídos no dia</td><td data-label="Quantidade">{cash.payouts_completed.count}</td><td data-label="Valor">{formatCents(Number(cash.payouts_completed.amount_cents))}</td></tr>
          </tbody>
        </table></div>
        <div className="inline-actions store-dashboard-shortcuts"><Link className="button-secondary" href={`/loja/repasses?de=${day}&ate=${day}`}>Ver gerados neste dia</Link><Link className="button-secondary" href="/loja/repasses?status=concluidos">Ver todos os concluídos</Link></div>
      </section>

      <section className="panel" id="vendedores">
        <div className="panel-header"><div><h2>Vendas por vendedor</h2><p>Por quem cadastrou a solicitação, como em Desempenho por vendedor.</p></div></div>
        {sellers.length === 0 ? <p className="empty-state">Nenhuma venda registrada em {formatDay(day)}. Consulte outro dia no seletor acima.</p> : <div className="overflow-x-auto px-3 pb-3"><table className="data-table store-cards">
          <thead><tr><th>Vendedor</th><th>Vendas</th><th>Valor</th></tr></thead>
          <tbody>{sellers.map((row, index) => <tr key={`${row.name}-${index}`}><td data-label="Vendedor">{sellerName(row.name)}</td><td data-label="Vendas">{row.count}</td><td data-label="Valor vendido">{formatCents(Number(row.amount_cents))}</td></tr>)}</tbody>
        </table></div>}
        {membership.role === "store_admin" && <div className="inline-actions store-dashboard-shortcuts"><Link className="button-secondary" href="/loja/desempenho">Abrir desempenho da equipe</Link></div>}
      </section>
    </>}
    <p className="page-footnote">Vendas canceladas depois não entram em Vendas. Pagamentos por baixa manual contam no dia informado como data do pagamento.</p>
  </div>;
}
