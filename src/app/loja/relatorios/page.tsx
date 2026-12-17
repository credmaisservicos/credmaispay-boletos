import { RankBars } from "@/components/charts";
import Link from "next/link";
import { CheckCircle2, Clock3, ShoppingBag, TrendingDown, TrendingUp } from "lucide-react";
import "./relatorios.css";
import { ErrorNote } from "@/components/ui";
import { ActionMenu } from "@/components/action-menu";
import { FinanceHeading, FinanceSummary } from "@/components/finance-workspace";
import { PrintCarnetButton } from "@/components/billing/print-carnet-button";
import "@/components/store/store-extras.css";
import { requireStoreCan } from "@/lib/store/context";
import { storeCan } from "@/lib/store/permissions";
import { loadPortfolioHistory } from "@/lib/store/portfolio-history";
import { loadSalesReport, readSalesReportPeriod, REPORT_CHANNEL_LABELS, REPORT_GROUP_LABELS, SALES_REPORT_SHORTCUTS, salesReportGroupLabel, salesResultLines, type SalesReportPeriod } from "@/lib/store/sales-report";
import { formatCents, formatDateTime, formatDay, formatMonth, todayInBrazil } from "@/lib/ui/labels";

type Benchmarks = { segment: string | null; store_ticket_cents: number; segment_ticket_cents: number; store_approval: number | null; segment_approval: number | null; refusal_reasons: { reason: string; count: number }[] };
const WEEKDAYS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const numbers = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });
const pct = (value: number) => new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 0 }).format(value);
const duration = (minutes: number | null) => minutes === null ? "—" : minutes < 60 ? `${numbers.format(minutes)} min` : minutes < 1440 ? `${numbers.format(minutes / 60)} h` : `${numbers.format(minutes / 1440)} dia(s)`;
const decided = (period: SalesReportPeriod) => period.approved + period.rejected;
const rate = (period: SalesReportPeriod) => decided(period) ? period.approved / decided(period) : 0;

function Delta({ now, before, better = "up", format = (value: number) => numbers.format(value) }: { now: number; before: number; better?: "up" | "down"; format?: (value: number) => string }) {
  if (!before && !now) return <small className="health-delta">Sem movimento nos dois períodos.</small>;
  const diff = now - before;
  const good = better === "up" ? diff >= 0 : diff <= 0;
  return <small className={`health-delta ${diff === 0 ? "" : good ? "is-good" : "is-bad"}`}>{diff === 0 ? "Igual ao período anterior" : <>{diff > 0 ? <TrendingUp size={13} aria-hidden="true" /> : <TrendingDown size={13} aria-hidden="true" />} {diff > 0 ? "+" : "−"}{format(Math.abs(diff))} vs. período anterior ({format(before)})</>}</small>;
}

/** Independent sections keep available results visible when one aggregate cannot be read. */
export default async function StoreReportsPage({ searchParams }: { searchParams: Promise<{ dias?: string; desde?: string; de?: string; ate?: string }> }) {
  const { client, storeId, membership } = await requireStoreCan("financeiro_ler");
  const canExport = storeCan(membership, "financeiro_exportar");
  const canExportPayouts = canExport && storeCan(membership, "repasses_ler");
  const canExportCash = canExport && storeCan(membership, "caixa_ler");
  const today = todayInBrazil();
  const dates = readSalesReportPeriod(await searchParams, today);
  const { from, to, days } = dates;
  const [portfolio, reportResponse, benchResponse, fillResponse] = await Promise.all([
    loadPortfolioHistory(client),
    loadSalesReport(client, dates),
    client.rpc("store_benchmarks"),
    client.rpc("store_fill_time", { p_store_id: storeId }),
  ]);
  const health = portfolio?.current;
  const report = reportResponse.data;
  const insights = report?.insights;
  const bench = benchResponse.error ? null : benchResponse.data as Benchmarks | null;
  const fill = fillResponse.error ? undefined : (fillResponse.data as { avg_minutes: number | null; form_count: number }[] | null)?.[0];
  const [now, before] = report?.periods ?? [];
  const delinquency = health && Number(health.open_cents) ? Number(health.overdue_cents) / Number(health.open_cents) : 0;
  const byHour = new Map(insights ? Object.entries(insights.by_hour).map(([hour, count]) => [Number(hour), Number(count)] as const) : []);
  const hours = byHour.size ? [...new Set([...Array.from({ length: 16 }, (_, index) => index + 7), ...byHour.keys()])].sort((a, b) => a - b).map((hour) => [hour, byHour.get(hour) ?? 0] as const) : [];
  const maxHour = Math.max(1, ...hours.map(([, count]) => count));
  const reasons = [...(bench?.refusal_reasons ?? [])].sort((a, b) => Number(b.count) - Number(a.count));
  const query = new URLSearchParams({ de: from, ate: to, unidade: storeId });

  return <div className="chronicle-page finance-module store-list-page store-reports rl-page">
    <FinanceHeading chronicle title="Relatórios da loja" backHref="/loja/financeiro" description="Confira a carteira de hoje e o resultado das vendas no período escolhido.">
      {canExport && report && <div className="inline-actions no-print"><PrintCarnetButton label="Imprimir relatório" /><ActionMenu label="Exportar" title="Arquivos de conferência">
        <a className="button-secondary" href={`/loja/relatorios/exportar?${query}`}>CSV do relatório</a>
        {canExportPayouts && <a className="button-secondary" href={`/loja/repasses/exportar?${query}`}>CSV de antecipações geradas no período</a>}
        {canExportCash && <a className="button-secondary" href={`/loja/caixa/exportar?${new URLSearchParams({ dia: today, unidade: storeId })}`}>CSV do caixa de hoje</a>}
      </ActionMenu></div>}
    </FinanceHeading>
    <nav className="finance-sections no-print" aria-label="Seções do relatório"><Link className="ob-chip" href="#carteira">Carteira hoje</Link><Link className="ob-chip" href="#resultados">Resultado do período</Link>{report?.financial_result && <Link className="ob-chip" href="#resultado-financeiro">Resultado financeiro</Link>}{report && <Link className="ob-chip" href="#vendas">Detalhes das vendas</Link>}<Link className="ob-chip" href="#referencias">Referências</Link></nav>
    <section className="chronicle-widget store-report-section" id="carteira">
      <div className="chronicle-widget-header"><div><h2>Carteira hoje</h2><p>Parcelas dos clientes em {formatDay(today)}, no horário de Brasília. A CredCompras faz a cobrança.</p></div><Link className="button-secondary no-print" href="/loja/cobrancas">Clientes em atraso</Link></div>
      {!health ? <ErrorNote retry>Não foi possível consultar a carteira atual.</ErrorNote> : <FinanceSummary label="Parcelas do crediário em aberto" metrics={[
        { label: "Saldo da carteira em aberto", value: formatCents(Number(health.open_cents)), detail: "Parcelas a vencer e vencidas ainda em aberto" },
        { label: "Saldo vencido", value: formatCents(Number(health.overdue_cents)), detail: Number(health.open_cents) > 0 ? `${pct(delinquency)} do saldo em aberto` : "Nenhuma parcela em aberto" },
        { label: "Clientes com atraso", value: String(health.late_customers), detail: "Cobrança pela CredCompras", href: "/loja/cobrancas" },
      ]} />}
      {portfolio && <details className="chronicle-widget ob-fold">
        <summary className="disclosure-button">Histórico mensal da inadimplência</summary>
        <div className="ob-fold-content overflow-x-auto">
          <p className="ob-quiet">Primeira posição registrada em cada mês. As datas das capturas seguem o horário de Brasília.</p>
          <table className="data-table store-cards">
            <thead><tr><th>Mês</th><th>Registrado em</th><th>Em aberto</th><th>Vencido</th><th>Inadimplência</th></tr></thead>
            <tbody>{portfolio.months.map(row => <tr key={row.month}><th scope="row">{formatMonth(row.month)}</th>
              {row.captured_at === null ? <td colSpan={4} data-label="Posição">Sem registro</td> : <>
                <td data-label="Registrado em">{formatDateTime(row.captured_at)}</td>
                <td data-label="Em aberto">{formatCents(row.open_cents)}</td><td data-label="Vencido">{formatCents(row.overdue_cents)}</td>
                <td data-label="Inadimplência">{row.open_cents > 0 ? pct(row.overdue_cents / row.open_cents) : "Sem saldo em aberto"}</td>
              </>}
            </tr>)}</tbody>
          </table>
        </div>
      </details>}
    </section>
    <section className="chronicle-widget store-report-section" id="resultados">
      <div className="chronicle-widget-header"><div><h2>Resultado do período</h2>{dates.valid && <p>De {formatDay(from)} a {formatDay(to)} · {days} dia(s), em comparação com {formatDay(dates.previousFrom)} a {formatDay(dates.previousTo)}.</p>}</div></div>
      <div className="rl-bar no-print">
        <form method="get" action="/loja/relatorios#resultados" className="rl-period" role="group" aria-label="Período dos resultados">
          <nav className="finance-sections" aria-label="Períodos prontos">{SALES_REPORT_SHORTCUTS.map(([key, label]) => <Link key={key} className="ob-chip" href={key === 30 ? "/loja/relatorios#resultados" : `/loja/relatorios?dias=${key}#resultados`} aria-current={dates.shortcut === key ? "true" : undefined}>{label}</Link>)}</nav>
          <label className="rl-since" htmlFor="rl-since">Data inicial<input id="rl-since" name="de" type="date" max={today} defaultValue={from} required /></label>
          <label className="rl-since" htmlFor="rl-until">Data final<input id="rl-until" name="ate" type="date" max={today} defaultValue={to} required /></label>
          <button className="chronicle-button" data-primary type="submit">Aplicar</button>
        </form>
      </div>

      {!dates.valid ? <ErrorNote>Confira as datas do período.</ErrorNote> : !now || !before ? <ErrorNote retry>Não foi possível calcular os resultados do período.</ErrorNote> : <div className="health-grid finance-period-figures">
        <article className="health-card"><span><ShoppingBag size={16} aria-hidden="true" /> Vendas no período</span><strong key={days} className="sv-swap">{formatCents(Number(now.sales_cents))}</strong><small>{now.sales} venda(s)</small><Delta now={Number(now.sales_cents)} before={Number(before.sales_cents)} format={formatCents} /></article>
        <article className="health-card"><span><CheckCircle2 size={16} aria-hidden="true" /> Taxa de aprovação</span><strong>{decided(now) ? pct(rate(now)) : "—"}</strong><small>{now.approved} aprovada(s) de {decided(now)} decisões · {now.rejected} recusada(s)</small>{decided(now) && decided(before) ? <Delta now={Math.round(rate(now) * 100)} before={Math.round(rate(before) * 100)} format={value => `${numbers.format(value)} ponto(s)`} /> : <small className="health-delta">Sem decisões suficientes nos dois períodos para comparar.</small>}</article>
        <article className="health-card"><span><Clock3 size={16} aria-hidden="true" /> Tempo médio de análise</span><strong>{duration(now.avg_minutes === null ? null : Number(now.avg_minutes))}</strong><small>Do envio até a primeira resposta.</small>{now.avg_minutes !== null && before.avg_minutes !== null ? <Delta now={Number(now.avg_minutes)} before={Number(before.avg_minutes)} better="down" format={duration} /> : <small className="health-delta">Sem tempo de análise nos dois períodos para comparar.</small>}</article>
      </div>}
    </section>

    {report?.financial_result && <section className="chronicle-widget store-report-section" id="resultado-financeiro" aria-labelledby="financial-result-title">
      <div className="chronicle-widget-header"><div><h2 id="financial-result-title">Resultado após tarifas e consultas</h2>
        <p>Vendas da unidade, comissão registrada, mensalidades por competência e consultas finalizadas, já com os estornos.</p>
      </div></div>
      <div className="overflow-x-auto"><table className="data-table">
        <thead><tr><th scope="col">Lançamento</th><th scope="col">Valor</th></tr></thead>
        <tbody>{salesResultLines(report.financial_result).map(row => <tr key={row.label}><th scope="row">{row.label}</th><td>{row.cents === null ? "Indisponível" : formatCents(row.cents)}</td></tr>)}</tbody>
      </table></div>
    </section>}

    {report && <section className="chronicle-widget store-report-section" id="vendas"><h2>Detalhes das vendas</h2>
      {(["segment", "product", "seller"] as const).map(group => {
        const rows = report.groups.filter(row => row.dimension === group);
        if (!rows.length) return null;
        return <details key={group} className="chronicle-widget ob-fold" open={group === "segment"}>
          <summary className="disclosure-button">Por {REPORT_GROUP_LABELS[group].toLocaleLowerCase("pt-BR")}</summary>
          <div className="ob-fold-content overflow-x-auto">
            {group === "product" && <p className="ob-quiet">No crediário, a quantidade representa vendas agrupadas pela descrição da proposta. No balcão, representa unidades registradas na venda.</p>}
            {group === "seller" && <p className="ob-quiet">O relatório usa quem criou a solicitação de crediário ou registrou a venda no balcão.</p>}
            <table className="data-table store-cards">
              <thead><tr><th>{REPORT_GROUP_LABELS[group]}</th><th>Canal</th><th>Quantidade</th><th>Valor</th></tr></thead>
              <tbody>{rows.map((row, index) => <tr key={`${row.channel}-${index}`}><td data-label={REPORT_GROUP_LABELS[group]}>{salesReportGroupLabel(row)}</td>
                <td data-label="Canal">{REPORT_CHANNEL_LABELS[row.channel]}</td><td data-label="Quantidade">{row.quantity}</td><td data-label="Valor">{formatCents(row.amount_cents)}</td></tr>)}</tbody>
            </table>
          </div>
        </details>;
      })}
    </section>}

    {insights && <section className="chronicle-widget store-report-section om-rise" id="conversao"><div><h2>Solicitações e vendas no crediário</h2></div>
      <div className="health-grid finance-period-figures">
        <article className="health-card"><span>Fichas online que viraram solicitação</span><strong>{Number(insights.forms) ? pct(Number(insights.forms_converted) / Number(insights.forms)) : "—"}</strong><small>{insights.forms_converted} de {insights.forms} ficha(s)</small><Link className="button-secondary" href="/loja/fichas">Ver fichas online</Link></article>
        <article className="health-card"><span>Vendas por solicitação enviada</span><strong>{Number(insights.submitted) ? pct(Number(insights.sales) / Number(insights.submitted)) : "—"}</strong><small>{insights.sales} venda(s) e {insights.submitted} solicitações enviadas no período. São contagens por data do evento.</small></article>
        <article className="health-card"><span>Ticket médio no crediário</span><strong>{Number(insights.sales) ? formatCents(Number(insights.avg_ticket_cents)) : "—"}</strong><small>{Number(insights.sales) ? `Média de ${numbers.format(Number(insights.avg_installments))} parcelas por venda.` : "Nenhuma venda no período para calcular a média."}</small></article>
        <article className="health-card"><RankBars title="Pedidos por dia da semana" empty="Sem pedidos no período." rows={Object.keys(insights.by_weekday).length ? WEEKDAYS.map((day, index) => ({ key: day, label: day, value: Number(insights.by_weekday[index] ?? 0), display: `${Number(insights.by_weekday[index] ?? 0)} pedido(s)` })) : []} /></article>
      </div>
    </section>}

    {insights && <details className="chronicle-widget rl-hours"><summary className="disclosure-button">Quando os pedidos chegam</summary><p className="ob-quiet">Pedidos por hora no período escolhido, no horário de Brasília.</p>
      {hours.length > 0
        ? <ul className="ob-hist rl-hist" role="img" aria-label={hours.map(([hour, count]) => `${hour} horas: ${count} pedidos`).join("; ")}>{hours.map(([hour, count], index) => <li key={hour} className={count === maxHour ? "is-on" : undefined} title={`${hour}h · ${count} pedido(s)`}><i className="om-grow-y" style={{ height: 4 + Math.round(count / maxHour * 90), animationDelay: `${index * 25}ms` }} />{hour}</li>)}</ul>
        : <p className="ob-quiet">Sem solicitações enviadas no período.</p>}
      {hours.length > 0 && <details className="report-chart-values"><summary className="disclosure-button">Ver quantidades por horário</summary><ul className="report-values">{hours.map(([hour, count]) => <li key={hour}><span>{hour}h</span><strong>{count} pedido(s)</strong></li>)}</ul></details>}
    </details>}
    <details className="chronicle-widget rl-references" id="referencias"><summary className="disclosure-button">Referências de atendimento e do segmento</summary>
    <section className="chronicle-widget store-report-section om-rise" id="atendimento"><div><h2>Preenchimento no balcão</h2><p>Referência fixa dos últimos 90 dias.</p></div>
      {!fill ? <ErrorNote retry>Não foi possível consultar o tempo de preenchimento das fichas.</ErrorNote> : <div className="health-grid"><article className="health-card"><span><Clock3 size={16} aria-hidden="true" /> Tempo médio de preenchimento</span><strong>{Number(fill.form_count) < 3 ? "Poucos dados" : duration(fill.avg_minutes === null ? null : Number(fill.avg_minutes))}</strong><small>Da abertura da ficha ao envio · {fill.form_count} ficha(s) nos últimos 90 dias.</small></article></div>}
    </section>

    <section className="chronicle-widget store-report-section om-rise" id="segmento"><div><h2>Comparação por segmento</h2><p>{bench?.segment ?? "Segmento da loja"} · ticket e aprovação em 90 dias; motivos de recusa em 6 meses.</p></div>
      {!bench ? <ErrorNote retry>Não foi possível consultar as referências do segmento.</ErrorNote> : <div className="health-grid finance-period-figures">
        <article className="health-card"><span>Ticket médio vs. segmento</span><strong>{formatCents(Number(bench.store_ticket_cents))}</strong><small>Média do segmento: {formatCents(Number(bench.segment_ticket_cents))} · últimos 90 dias.</small><small>Esta referência não informa o tamanho da amostra. Um valor zero pode indicar ausência de vendas.</small></article>
        <article className="health-card"><span>Aprovação vs. segmento</span><strong>{bench.store_approval === null ? "—" : pct(Number(bench.store_approval))}</strong><small>Segmento: {bench.segment_approval === null ? "Sem amostra disponível" : pct(Number(bench.segment_approval))} · últimos 90 dias.</small></article>
        <article className="health-card"><span>Motivos de recusa da loja</span><small>Últimos 6 meses · do mais frequente ao menos frequente.</small><RankBars title="" hatch empty="Nenhuma recusa registrada nesse intervalo." rows={reasons.map(row => ({ key: row.reason, label: row.reason, value: Number(row.count), display: `${Number(row.count)}x` }))} /></article>
      </div>}
    </section>
    </details>
  </div>;
}
