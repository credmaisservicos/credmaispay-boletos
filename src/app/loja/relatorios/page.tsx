import { RankBars, RingChart } from "@/components/charts";
import Link from "next/link";
import { AlertTriangle, CheckCircle2, Clock3, ShoppingBag, TrendingDown, TrendingUp, Users } from "lucide-react";
import "./relatorios.css";
import { ErrorNote } from "@/components/ui";
import { ActionMenu } from "@/components/action-menu";
import { PrintCarnetButton } from "@/components/billing/print-carnet-button";
import "@/components/store/store-extras.css";
import { requireStoreCan } from "@/lib/store/context";
import { formatCents, formatDay, todayInBrazil } from "@/lib/ui/labels";

type Period = { offset: number; submitted: number; approved: number; rejected: number; sales: number; sales_cents: number; avg_minutes: number | null };
type Insights = { forms: number; forms_converted: number; submitted: number; sales: number; avg_ticket_cents: number; avg_installments: number; top_products: { product: string; count: number; cents: number }[]; by_hour: Record<string, number>; by_weekday: Record<string, number> };
type Health = { days: number; open_cents: number; overdue_cents: number; late_customers: number; periods: Period[] };
type Benchmarks = { segment: string | null; store_ticket_cents: number; segment_ticket_cents: number; store_approval: number | null; segment_approval: number | null; refusal_reasons: { reason: string; count: number }[] };
const PERIODS = [["7", "7 dias"], ["30", "30 dias"], ["90", "90 dias"], ["180", "180 dias"], ["365", "12 meses"]] as const;
const WEEKDAYS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const numbers = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });
const pct = (value: number) => new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 0 }).format(value);
const duration = (minutes: number | null) => minutes === null ? "—" : minutes < 60 ? `${numbers.format(minutes)} min` : minutes < 1440 ? `${numbers.format(minutes / 60)} h` : `${numbers.format(minutes / 1440)} dia(s)`;
const decided = (period: Period) => Number(period.approved) + Number(period.rejected);
const rate = (period: Period) => decided(period) ? Number(period.approved) / decided(period) : 0;

function Delta({ now, before, better = "up", format = (value: number) => numbers.format(value) }: { now: number; before: number; better?: "up" | "down"; format?: (value: number) => string }) {
  if (!before && !now) return <small className="health-delta">Sem movimento nos dois períodos.</small>;
  const diff = now - before;
  const good = better === "up" ? diff >= 0 : diff <= 0;
  return <small className={`health-delta ${diff === 0 ? "" : good ? "is-good" : "is-bad"}`}>{diff === 0 ? "Igual ao período anterior" : <>{diff > 0 ? <TrendingUp size={13} aria-hidden="true" /> : <TrendingDown size={13} aria-hidden="true" />} {diff > 0 ? "+" : "−"}{format(Math.abs(diff))} vs. período anterior ({format(before)})</>}</small>;
}

/** Independent sections keep available results visible when one aggregate cannot be read. */
export default async function StoreReportsPage({ searchParams }: { searchParams: Promise<{ dias?: string; desde?: string }> }) {
  const { client, storeId } = await requireStoreCan("financeiro");
  const { dias: requested, desde } = await searchParams;
  // The reports are rolling windows ending today (7 to 365 days in the database): a start date becomes the day count.
  const today = todayInBrazil();
  const sinceDays = /^\d{4}-\d{2}-\d{2}$/.test(desde ?? "") && !Number.isNaN(Date.parse(`${desde}T12:00:00Z`)) ? Math.round((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${desde}T12:00:00Z`)) / 86_400_000) + 1 : null;
  const days = sinceDays !== null ? Math.min(365, Math.max(7, sinceDays)) : PERIODS.some(([key]) => key === requested) ? Number(requested) : 30;
  const sinceDay = new Date(Date.parse(`${today}T12:00:00Z`) - (days - 1) * 86_400_000).toISOString().slice(0, 10);
  const [healthResponse, insightResponse, benchResponse, fillResponse] = await Promise.all([
    client.rpc("store_portfolio_health", { p_days: days }),
    client.rpc("store_insights", { p_days: days }),
    client.rpc("store_benchmarks"),
    client.rpc("store_fill_time", { p_store_id: storeId }),
  ]);
  const health = healthResponse.error ? null : healthResponse.data as Health | null;
  const insights = insightResponse.error ? null : insightResponse.data as Insights | null;
  const bench = benchResponse.error ? null : benchResponse.data as Benchmarks | null;
  const fill = fillResponse.error ? undefined : (fillResponse.data as { avg_minutes: number | null; form_count: number }[] | null)?.[0];
  const now = health?.periods.find(period => Number(period.offset) === 0);
  const before = health?.periods.find(period => Number(period.offset) === 1);
  const delinquency = health && Number(health.open_cents) ? Number(health.overdue_cents) / Number(health.open_cents) : 0;
  const byHour = new Map(insights ? Object.entries(insights.by_hour).map(([hour, count]) => [Number(hour), Number(count)] as const) : []);
  const hours = byHour.size ? [...new Set([...Array.from({ length: 16 }, (_, index) => index + 7), ...byHour.keys()])].sort((a, b) => a - b).map((hour) => [hour, byHour.get(hour) ?? 0] as const) : [];
  const maxHour = Math.max(1, ...hours.map(([, count]) => count));
  const products = [...(insights?.top_products ?? [])].sort((a, b) => Number(b.count) - Number(a.count) || Number(b.cents) - Number(a.cents));
  const reasons = [...(bench?.refusal_reasons ?? [])].sort((a, b) => Number(b.count) - Number(a.count));

  return <div className="page-content store-list-page store-reports ob-page rl-page">
    <header className="ob-hello om-rise"><div><p>Financeiro · de {formatDay(sinceDay)} até hoje ({days} dias){sinceDays !== null && sinceDays !== days ? " · o relatório cobre de 7 dias a 12 meses" : ""}</p><h1>Saúde da carteira</h1><p>Vendas, aprovação, atraso e conversão da loja, com o período anterior ao lado para comparar.</p></div><div className="ob-acts no-print"><ActionMenu label="Exportar" title={`Exportar o relatório de ${days} dias`}><a className="button-secondary" href={`/loja/repasses/exportar?de=${sinceDay}&ate=${today}`}>Antecipações do período (CSV)</a><a className="button-secondary" href={`/loja/caixa/exportar?dia=${today}`}>Caixa de hoje (CSV)</a><PrintCarnetButton label="Imprimir relatório ou salvar PDF" /></ActionMenu><Link className="ob-btn" href="/loja/caixa">Caixa do dia</Link><Link className="ob-btn" href="/loja/cobrancas">Clientes em atraso</Link></div></header>
    <div className="rl-bar no-print">
    <form method="get" action="/loja/relatorios" className="rl-period" role="group" aria-label="Período dos resultados">
      <nav className="ob-chips" aria-label="Períodos prontos">{PERIODS.map(([key, label]) => <Link key={key} className="ob-chip" href={key === "30" ? "/loja/relatorios" : `/loja/relatorios?dias=${key}`} aria-current={sinceDays === null && String(days) === key ? "true" : undefined}>{label}</Link>)}</nav>
      <label className="rl-since" htmlFor="rl-since">Desde<input id="rl-since" name="desde" type="date" min={new Date(Date.parse(`${today}T12:00:00Z`) - 364 * 86_400_000).toISOString().slice(0, 10)} max={new Date(Date.parse(`${today}T12:00:00Z`) - 6 * 86_400_000).toISOString().slice(0, 10)} defaultValue={sinceDays !== null ? sinceDay : ""} required /></label>
      <span className="rl-until">até hoje</span>
      <button className="ob-chip" type="submit">Aplicar</button>
    </form>
    <nav className="ob-chips" aria-label="Seções do relatório">{[["resultados", "Resultados"], ["carteira", "Carteira hoje"], ["conversao", "Conversão"], ["atendimento", "Atendimento"], ["segmento", "Segmento"]].map(([id, label]) => <Link key={id} className="ob-chip" href={`#${id}`}>{label}</Link>)}</nav>
    </div>
    <nav className="ob-grid rl-map om-stagger no-print" aria-label="Mapa do relatório">
      <Link className="ob-card om-lift" href="#resultados"><h2>Vendas</h2><strong key={days} className="rl-num sv-swap">{now ? formatCents(Number(now.sales_cents)) : "—"}</strong><small>{now ? `${now.sales} venda(s) no período` : "indisponível"}</small></Link>
      <Link className="ob-card om-lift" href="#resultados"><h2>Aprovação</h2><strong className="rl-num">{now && decided(now) ? pct(rate(now)) : "—"}</strong><small>das solicitações decididas</small></Link>
      <Link className="ob-card om-lift" href="#carteira"><h2>Inadimplência</h2><strong className={`rl-num${delinquency > 0.1 ? " is-bad" : ""}`}>{health && Number(health.open_cents) > 0 ? pct(delinquency) : "—"}</strong><small>{health ? `${health.late_customers} cliente(s) com atraso` : "indisponível"}</small></Link>
      <Link className="ob-card om-lift" href="#conversao"><h2>Fichas → venda</h2><strong className="rl-num">{insights && Number(insights.submitted) ? pct(Number(insights.sales) / Number(insights.submitted)) : "—"}</strong><small>conversão do período</small></Link>
    </nav>
    <div className="rl-lead">
    {insights && <section className="ob-card rl-main om-rise" aria-label="Horários com mais pedidos"><div className="ob-head"><div><h2>Quando os pedidos chegam</h2><p>Pedidos por hora, horário de Brasília, últimos {days} dias.</p></div></div>
      {hours.length > 0
        ? <ul className="ob-hist rl-hist" role="img" aria-label={hours.map(([hour, count]) => `${hour} horas: ${count} pedidos`).join("; ")}>{hours.map(([hour, count], index) => <li key={hour} className={count === maxHour ? "is-on" : undefined} title={`${hour}h · ${count} pedido(s)`}><i className="om-grow-y" style={{ height: 4 + Math.round(count / maxHour * 90), animationDelay: `${index * 25}ms` }} />{hour}</li>)}</ul>
        : <><ul className="ob-hist rl-hist" aria-hidden>{Array.from({ length: 16 }, (_, index) => <li key={index}><i />{index + 7}</li>)}</ul><p className="ob-quiet">Sem pedidos no período. Cada solicitação enviada conta no horário em que chegou; mande fichas online para ver o pico do seu balcão.</p></>}</section>}
    {now && before && <section className="ob-card rl-compare om-rise" aria-labelledby="rl-compare-title"><div className="ob-head"><div><h2 id="rl-compare-title">Vendas: agora vs. antes</h2><p>{days} dias atuais e os {days} anteriores.</p></div></div>
      <ul className="rl-pair">{[["Período anterior", Number(before.sales_cents), Number(before.sales), false], ["Últimos " + days + " dias", Number(now.sales_cents), Number(now.sales), true]].map(([label, cents, count, current]) => <li key={String(label)} className={current ? "is-now" : undefined}>
        <span className="rl-pair-top"><span>{label}</span><strong>{formatCents(Number(cents))}</strong></span>
        <span className="rl-pair-track" aria-hidden><i className="om-grow" style={{ width: `${Math.round(Number(cents) / Math.max(1, Number(now.sales_cents), Number(before.sales_cents)) * 100)}%` }} /></span>
        <small>{String(count)} venda(s)</small>
      </li>)}</ul>
      <Delta now={Number(now.sales_cents)} before={Number(before.sales_cents)} format={formatCents} /></section>}
    </div>

    <section className="store-report-section om-rise" id="resultados"><div><h2>Resultado do período</h2><p>Últimos {days} dias comparados aos {days} dias anteriores.</p></div>
      {!health || !now || !before ? <ErrorNote retry>Não foi possível calcular os resultados do período.</ErrorNote> : <div className="health-grid om-stagger">
        <article className="health-card"><span><ShoppingBag size={16} aria-hidden="true" /> Vendas no período</span><strong key={days} className="sv-swap">{formatCents(Number(now.sales_cents))}</strong><small>{now.sales} venda(s)</small><Delta now={Number(now.sales_cents)} before={Number(before.sales_cents)} format={formatCents} /></article>
        <article className="health-card"><span><CheckCircle2 size={16} aria-hidden="true" /> Taxa de aprovação</span><strong>{decided(now) ? pct(rate(now)) : "—"}</strong><small>{now.approved} aprovada(s) · {now.rejected} recusada(s) de {now.submitted} enviada(s)</small>{decided(now) && decided(before) ? <Delta now={Math.round(rate(now) * 100)} before={Math.round(rate(before) * 100)} format={value => `${numbers.format(value)} ponto(s)`} /> : <small className="health-delta">Sem decisões suficientes nos dois períodos para comparar.</small>}</article>
        <article className="health-card"><span><Clock3 size={16} aria-hidden="true" /> Tempo médio de análise</span><strong>{duration(now.avg_minutes === null ? null : Number(now.avg_minutes))}</strong><small>Do envio até a primeira resposta.</small>{now.avg_minutes !== null && before.avg_minutes !== null ? <Delta now={Number(now.avg_minutes)} before={Number(before.avg_minutes)} better="down" format={duration} /> : <small className="health-delta">Sem tempo de análise nos dois períodos para comparar.</small>}</article>
      </div>}
    </section>

    <section className="store-report-section om-rise" id="carteira"><div><h2>Carteira hoje</h2><p>Posição de {formatDay(todayInBrazil())}. Estes números não dependem do filtro de período.</p></div>
      {!health ? <ErrorNote retry>Não foi possível consultar a carteira atual.</ErrorNote> : <div className="health-grid om-stagger">
        <article className="health-card"><RingChart title="Vencido sobre o aberto" share={Number(health.open_cents) > 0 ? Math.min(1, Number(health.overdue_cents) / Number(health.open_cents)) : 0} center={Number(health.open_cents) > 0 ? pct(delinquency) : "0%"} centerLabel="vencido" rows={[{ label: "Vencido", display: formatCents(Number(health.overdue_cents)), tone: "solid" }, { label: "Em aberto", display: formatCents(Number(health.open_cents)), tone: "hollow" }]} /></article>
        <article className={`health-card ${delinquency > 0.1 ? "is-bad" : ""}`}><span><AlertTriangle size={16} aria-hidden="true" /> Inadimplência</span><strong>{Number(health.open_cents) > 0 ? pct(delinquency) : "—"}</strong><small>{Number(health.open_cents) > 0 ? `${formatCents(Number(health.overdue_cents))} vencido de ${formatCents(Number(health.open_cents))} em aberto` : "Nenhuma parcela em aberto para calcular a proporção."}</small>{Number(health.overdue_cents) > 0 && <Link className="button-secondary" href="/loja/clientes?filtro=atraso">Ver clientes em atraso</Link>}</article>
        <article className="health-card"><span><Users size={16} aria-hidden="true" /> Clientes com atraso</span><strong>{health.late_customers}</strong><small>A cobrança dos clientes é feita pela CredMaisPay.</small>{Number(health.late_customers) > 0 && <Link className="button-secondary" href="/loja/clientes?filtro=atraso">Ver quem são</Link>}</article>
      </div>}
    </section>

    <section className="store-report-section om-rise" id="conversao"><div><h2>Do contato à venda</h2><p>Movimento dos últimos {days} dias. Produtos ordenados por quantidade de vendas.</p></div>
      {!insights ? <ErrorNote retry>Não foi possível calcular conversões, produtos e horários.</ErrorNote> : <div className="health-grid om-stagger">
        <article className="health-card"><span>Fichas online que viraram solicitação</span><strong>{Number(insights.forms) ? pct(Number(insights.forms_converted) / Number(insights.forms)) : "—"}</strong><small>{insights.forms_converted} de {insights.forms} ficha(s)</small><Link className="button-secondary" href="/loja/fichas">Ver fichas online</Link></article>
        <article className="health-card"><span>Solicitação → venda</span><strong>{Number(insights.submitted) ? pct(Number(insights.sales) / Number(insights.submitted)) : "—"}</strong><small>{insights.sales} venda(s) e {insights.submitted} solicitações enviadas no período. São contagens por data do evento.</small></article>
        <article className="health-card"><span>Ticket médio no crediário</span><strong>{Number(insights.sales) ? formatCents(Number(insights.avg_ticket_cents)) : "—"}</strong><small>{Number(insights.sales) ? `Média de ${numbers.format(Number(insights.avg_installments))} parcelas por venda.` : "Nenhuma venda no período para calcular a média."}</small></article>
        <article className="health-card"><span>Produtos mais vendidos</span>{products.length ? <ol className="top-products">{products.map(item => <li key={item.product}><strong>{item.product}</strong><small>{item.count} venda(s) · {formatCents(Number(item.cents))}</small></li>)}</ol> : <small>Nenhuma venda no período.</small>}</article>
        <article className="health-card report-hours"><span>Horários com mais pedidos</span><small>Horário de Brasília · últimos {days} dias.</small>{hours.length ? <><div className="report-hour-scroll"><div className="hour-bars" role="img" aria-label={hours.map(([hour, count]) => `${hour} horas: ${count} pedidos`).join("; ")}>{hours.map(([hour, count]) => <div key={hour} title={`${hour}h · ${count} pedido(s)`}><span aria-hidden="true" style={{ height: `${Math.round(count / maxHour * 100)}%` }} /><small>{hour}h</small></div>)}</div></div><details className="report-chart-values"><summary className="disclosure-button">Ver quantidades por horário</summary><ul className="report-values">{hours.map(([hour, count]) => <li key={hour}><span>{hour}h</span><strong>{count} pedido(s)</strong></li>)}</ul></details></> : <small>Sem pedidos no período.</small>}</article>
        <article className="health-card"><RankBars title="Pedidos por dia da semana" empty="Sem pedidos no período." rows={Object.keys(insights.by_weekday).length ? WEEKDAYS.map((day, index) => ({ key: day, label: day, value: Number(insights.by_weekday[index] ?? 0), display: `${Number(insights.by_weekday[index] ?? 0)} pedido(s)` })) : []} /></article>
      </div>}
    </section>

    <section className="store-report-section om-rise" id="atendimento"><div><h2>Preenchimento no balcão</h2><p>Referência fixa dos últimos 90 dias.</p></div>
      {!fill ? <ErrorNote retry>Não foi possível consultar o tempo de preenchimento das fichas.</ErrorNote> : <div className="health-grid"><article className="health-card"><span><Clock3 size={16} aria-hidden="true" /> Tempo médio de preenchimento</span><strong>{Number(fill.form_count) < 3 ? "Poucos dados" : duration(fill.avg_minutes === null ? null : Number(fill.avg_minutes))}</strong><small>Da abertura da ficha ao envio · {fill.form_count} ficha(s) nos últimos 90 dias.</small></article></div>}
    </section>

    <section className="store-report-section om-rise" id="segmento"><div><h2>Comparação por segmento</h2><p>{bench?.segment ?? "Segmento da loja"} · ticket e aprovação em 90 dias; motivos de recusa em 6 meses.</p></div>
      {!bench ? <ErrorNote retry>Não foi possível consultar as referências do segmento.</ErrorNote> : <div className="health-grid om-stagger">
        <article className="health-card"><span>Ticket médio vs. segmento</span><strong>{formatCents(Number(bench.store_ticket_cents))}</strong><small>Média do segmento: {formatCents(Number(bench.segment_ticket_cents))} · últimos 90 dias.</small><small>Esta referência não informa o tamanho da amostra. Um valor zero pode indicar ausência de vendas.</small></article>
        <article className="health-card"><span>Aprovação vs. segmento</span><strong>{bench.store_approval === null ? "—" : pct(Number(bench.store_approval))}</strong><small>Segmento: {bench.segment_approval === null ? "Sem amostra disponível" : pct(Number(bench.segment_approval))} · últimos 90 dias.</small></article>
        <article className="health-card"><span>Motivos de recusa da loja</span><small>Últimos 6 meses · do mais frequente ao menos frequente.</small><RankBars title="" hatch empty="Nenhuma recusa registrada nesse intervalo." rows={reasons.map(row => ({ key: row.reason, label: row.reason, value: Number(row.count), display: `${Number(row.count)}x` }))} /></article>
      </div>}
    </section>
    <p className="page-footnote">Inadimplência é a proporção entre parcelas vencidas e não pagas e o total em aberto hoje. “—” indica falta de base para calcular taxas e tempos.</p>
  </div>;
}
