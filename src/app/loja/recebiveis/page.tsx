import Link from "next/link";
import { AlertTriangle, CalendarClock, Download, Wallet } from "lucide-react";
import { ActionMenu } from "@/components/action-menu";
import { ErrorNote, Metric } from "@/components/ui";
import { MonthBars } from "@/components/month-bars";
import { requireStoreCan } from "@/lib/store/context";
import { storeCan } from "@/lib/store/permissions";
import { filterReceivables, readReceivableFilters, type ReceivableRow } from "@/lib/store/receivable-filters";
import { formatCents, todayInBrazil } from "@/lib/ui/labels";

const monthLabel = (month: string) => new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}T12:00:00Z`));

export default async function StoreReceivablesPage({ searchParams }: { searchParams: Promise<{ meses?: string; situacao?: string }> }) {
  const { client, storeId, membership } = await requireStoreCan("financeiro");
  const filters = readReceivableFilters(await searchParams);
  const [{ data, error }, { data: paid, error: paidError }, { data: benchmarkData, error: benchmarkError }] = await Promise.all([
    client.rpc("store_receivables_calendar"), client.rpc("payout_summary", { p_store_id: storeId }), client.rpc("store_benchmarks"),
  ]);
  const benchmark = benchmarkData as { receivable_30: number; receivable_60: number; receivable_90: number } | null;
  const rows = ((data ?? []) as ReceivableRow[]).map((row) => ({ ...row, cents: Number(row.cents), items: Number(row.items) }));
  const today = todayInBrazil(), thisMonth = today.slice(0, 7);
  const selected = filterReceivables(rows, filters, today);
  const selectedTotal = selected.reduce((sum, row) => sum + row.cents, 0);
  const selectedItems = selected.reduce((sum, row) => sum + row.items, 0);
  const late = rows.filter((row) => row.late).reduce((sum, row) => sum + row.cents, 0);
  const lateItems = rows.filter((row) => row.late).reduce((sum, row) => sum + row.items, 0);
  const upcoming = rows.filter((row) => !row.late);
  const upcomingTotal = upcoming.reduce((sum, row) => sum + row.cents, 0);
  const received = ((paid ?? []) as { status: string; amount_cents: number }[]).filter((row) => row.status === "completed").reduce((sum, row) => sum + Number(row.amount_cents), 0);
  const months = [...new Set(selected.map((row) => row.month))];
  const monthCents = (month: string) => selected.filter((row) => row.month === month).reduce((sum, row) => sum + row.cents, 0);
  const shortMonth = (month: string) => new Intl.DateTimeFormat("pt-BR", { month: "short", year: "2-digit", timeZone: "UTC" }).format(new Date(`${month}T12:00:00Z`));
  const exportSearch = new URLSearchParams({ meses: filters.months, situacao: filters.status });
  const statusLabel = filters.status === "avencer" ? "A vencer" : filters.status === "atraso" ? "Em atraso" : "A vencer e em atraso";

  return <div className="page-content store-list-page store-receivables">
    <div className="page-heading"><div><p className="eyebrow">Financeiro</p><h1>A receber</h1><p>Previsão líquida, já descontada a comissão. O valor depende do pagamento dos clientes.</p></div>
      <div className="inline-actions"><Link className="button-secondary" href="/loja/repasses">Ver repasses</Link><ActionMenu label="Baixar" title="Arquivos para conferência"><a className="button-secondary" href={`/loja/recebiveis/exportar?${exportSearch}`}><Download size={16} aria-hidden /> CSV do calendário filtrado</a><a className="button-secondary" href="/loja/repasses/ofx">OFX de todos os repasses concluídos</a></ActionMenu></div></div>
    {(error || paidError) && <ErrorNote retry>Alguns valores não puderam ser consultados. Os indicadores indisponíveis aparecem como —.</ErrorNote>}
    <section aria-label="Toda a carteira" className="store-finance-overview"><p className="page-footnote">Resumo de toda a carteira. Os seletores abaixo alteram somente o calendário, o gráfico e seu CSV.</p><div className="metric-grid">
      <Metric label="Previsto a vencer" value={error ? "—" : formatCents(upcomingTotal)} note={error ? "Consulta indisponível" : `${upcoming.reduce((sum, row) => sum + row.items, 0)} parcela(s) a vencer`} icon={<CalendarClock size={18} />} />
      <Metric label="Em atraso" value={error ? "—" : formatCents(late)} note={error ? "Consulta indisponível" : `${lateItems} parcela(s) · cobrança pela CredMaisPay`} icon={<AlertTriangle size={18} />} accent={!error && late > 0} href={!error && late > 0 ? "/loja/clientes?filtro=atraso" : undefined} />
      <Metric label="Já repassado" value={paidError ? "—" : formatCents(received)} note="Repasses concluídos · todo o histórico" icon={<Wallet size={18} />} href="/loja/repasses?status=concluidos" />
    </div></section>
    <details className="panel store-list-insights"><summary className="disclosure-button">Previsão acumulada de caixa</summary>{benchmarkError || !benchmark ? <ErrorNote retry>Previsão acumulada indisponível.</ErrorNote> : <dl className="store-receivable-forecast"><div><dt>Até o fim deste mês</dt><dd>{formatCents(Number(benchmark.receivable_30))}</dd></div><div><dt>Em 2 meses</dt><dd>{formatCents(Number(benchmark.receivable_60))}</dd></div><div><dt>Em 3 meses</dt><dd>{formatCents(Number(benchmark.receivable_90))}</dd></div></dl>}<p className="page-footnote">Valores acumulados se os clientes pagarem em dia, independentemente dos filtros do calendário.</p></details>
    <section className="panel" aria-labelledby="receivable-calendar-title">
      <div className="panel-header"><div><h2 id="receivable-calendar-title">Calendário de recebimentos</h2><p>O horizonte limita os meses a vencer. Valores atrasados permanecem visíveis quando selecionados.</p></div></div>
      <form method="get" className="search-form">
        <label className="store-filter-field" htmlFor="receivable-horizon">Meses a vencer<select id="receivable-horizon" name="meses" defaultValue={filters.months}><option value="3">Próximos 3 meses</option><option value="6">Próximos 6 meses</option><option value="12">Próximos 12 meses</option><option value="todos">Todo o calendário</option></select></label>
        <label className="store-filter-field" htmlFor="receivable-status">Situação<select id="receivable-status" name="situacao" defaultValue={filters.status}><option value="avencer">A vencer</option><option value="atraso">Em atraso</option><option value="todas">A vencer e em atraso</option></select></label>
        <button className="button-secondary" type="submit">Aplicar</button><Link className="button-secondary" href="/loja/recebiveis">Restaurar padrão</Link>
      </form>
      {!error && <p className="store-result-summary" role="status">{statusLabel} · {selectedItems} parcela(s) · {formatCents(selectedTotal)} no calendário selecionado</p>}
    </section>
    {error ? <ErrorNote retry>Não foi possível carregar o calendário.</ErrorNote> : selected.length === 0 ? <div className="empty-state"><p>{rows.length ? "Nenhum recebimento corresponde a este período e situação." : "A previsão aparece após uma venda no crediário com valores pendentes."}</p><div className="inline-actions"><Link className="button-secondary" href="/loja/recebiveis?meses=todos&situacao=todas">Ver todo o calendário</Link>{storeCan(membership, "vender") && <Link className="button-primary" href="/loja/solicitacoes/nova">Nova solicitação</Link>}</div></div> : <>
      <section className="panel store-receivable-chart"><MonthBars currentKey={months.includes(thisMonth) ? thisMonth : null} title="Recebimentos por mês" caption={`${statusLabel} · valores do calendário selecionado`} points={months.map((month) => ({ key: month, label: shortMonth(month), value: monthCents(month), display: formatCents(monthCents(month)) }))} /></section>
      <section className="panel"><div className="panel-header"><div><h2>Mês a mês</h2><p>{months.length} mês(es) com valores no filtro</p></div></div><ul className="store-receivable-months">{months.map((month) => <li key={month} aria-current={month.slice(0, 7) === thisMonth ? "date" : undefined}><h3>{monthLabel(month)}{month.slice(0, 7) === thisMonth && <small> · este mês</small>}</h3><dl>{selected.filter((row) => row.month === month).map((row) => <div key={String(row.late)}><dt>{row.late ? "Em atraso" : "A vencer"} · {row.items} parcela(s)</dt><dd>{formatCents(row.cents)}</dd></div>)}</dl></li>)}</ul></section>
    </>}
    <p className="page-footnote">Estimativa: o valor vira repasse quando o cliente paga. A CredMaisPay realiza a cobrança; a loja acompanha os recebimentos.</p>
  </div>;
}
