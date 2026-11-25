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
  const { client, storeId, membership } = await requireStoreCan("financeiro_ler");
  const canExport = storeCan(membership, "financeiro_exportar");
  const canExportPayouts = canExport && storeCan(membership, "repasses_ler");
  const canExportCash = canExport && storeCan(membership, "caixa_ler");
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
    <FinanceHeading title="Relatórios da loja" backHref="/loja/financeiro" description="Confira a carteira de hoje e o resultado das vendas no período escolhido.">
      {canExport && <div className="inline-actions no-print"><PrintCarnetButton label="Imprimir relatório" />{(canExportPayouts || canExportCash) && <ActionMenu label="Exportar dados relacionados" title="Arquivos de conferência">
        {canExportPayouts && <a className="button-secondary" href={`/loja/repasses/exportar?de=${sinceDay}&ate=${today}`}>CSV de antecipações geradas no período</a>}
        {canExportCash && <a className="button-secondary" href={`/loja/caixa/exportar?dia=${today}`}>CSV do caixa de hoje</a>}
      </ActionMenu>}</div>}
    </FinanceHeading>
    <nav className="ob-chips no-print" aria-label="Seções do relatório"><Link className="ob-chip" href="#carteira">Carteira hoje</Link><Link className="ob-chip" href="#resultados">Resultado do período</Link><Link className="ob-chip" href="#referencias">Referências</Link></nav>
    <section className="store-report-section" id="carteira">
      <div className="ob-head"><div><h2>Carteira hoje</h2><p>Parcelas dos clientes em {formatDay(today)}, no horário de Brasília. A CredMaisPay faz a cobrança.</p></div><Link className="button-secondary no-print" href="/loja/cobrancas">Clientes em atraso</Link></div>
      {!health ? <ErrorNote retry>Não foi possível consultar a carteira atual.</ErrorNote> : <FinanceSummary label="Parcelas do crediário em aberto" metrics={[
        { label: "Saldo da carteira em aberto", value: formatCents(Number(health.open_cents)), detail: "Parcelas a vencer e vencidas ainda em aberto" },
        { label: "Saldo vencido", value: formatCents(Number(health.overdue_cents)), detail: Number(health.open_cents) > 0 ? `${pct(delinquency)} do saldo em aberto` : "Nenhuma parcela em aberto" },
        { label: "Clientes com atraso", value: String(health.late_customers), detail: "Cobrança pela CredMaisPay", href: "/loja/cobrancas" },
      ]} />}
    </section>
    <section className="store-report-section" id="resultados">
      <div className="ob-head"><div><h2>Resultado do período</h2><p>De {formatDay(sinceDay)} a {formatDay(today)} · {days} dias comparados aos {days} anteriores.{sinceDays !== null && sinceDays !== days && " O início foi ajustado ao limite de 7 a 365 dias."}</p></div></div>
      <div className="rl-bar no-print">
        <form method="get" action="/loja/relatorios#resultados" className="rl-period" role="group" aria-label="Período dos resultados">
          <nav className="ob-chips" aria-label="Períodos prontos">{PERIODS.map(([key, label]) => <Link key={key} className="ob-chip" href={key === "30" ? "/loja/relatorios#resultados" : `/loja/relatorios?dias=${key}#resultados`} aria-current={sinceDays === null && String(days) === key ? "true" : undefined}>{label}</Link>)}</nav>
          <label className="rl-since" htmlFor="rl-since">Desde<input id="rl-since" name="desde" type="date" min={new Date(Date.parse(`${today}T12:00:00Z`) - 364 * 86_400_000).toISOString().slice(0, 10)} max={new Date(Date.parse(`${today}T12:00:00Z`) - 6 * 86_400_000).toISOString().slice(0, 10)} defaultValue={sinceDays !== null ? sinceDay : ""} required /></label>
          <span className="rl-until">até hoje</span>
          <button className="ob-chip" type="submit">Aplicar</button>
        </form>
      </div>

      {!health || !now || !before ? <ErrorNote retry>Não foi possível calcular os resultados do período.</ErrorNote> : <div className="health-grid om-stagger">
        <article className="health-card"><span><ShoppingBag size={16} aria-hidden="true" /> Vendas no período</span><strong key={days} className="sv-swap">{formatCents(Number(now.sales_cents))}</strong><small>{now.sales} venda(s)</small><Delta now={Number(now.sales_cents)} before={Number(before.sales_cents)} format={formatCents} /></article>
        <article className="health-card"><span><CheckCircle2 size={16} aria-hidden="true" /> Taxa de aprovação</span><strong>{decided(now) ? pct(rate(now)) : "—"}</strong><small>{now.approved} aprovada(s) de {decided(now)} decisões · {now.rejected} recusada(s)</small>{decided(now) && decided(before) ? <Delta now={Math.round(rate(now) * 100)} before={Math.round(rate(before) * 100)} format={value => `${numbers.format(value)} ponto(s)`} /> : <small className="health-delta">Sem decisões suficientes nos dois períodos para comparar.</small>}</article>
        <article className="health-card"><span><Clock3 size={16} aria-hidden="true" /> Tempo médio de análise</span><strong>{duration(now.avg_minutes === null ? null : Number(now.avg_minutes))}</strong><small>Do envio até a primeira resposta.</small>{now.avg_minutes !== null && before.avg_minutes !== null ? <Delta now={Number(now.avg_minutes)} before={Number(before.avg_minutes)} better="down" format={duration} /> : <small className="health-delta">Sem tempo de análise nos dois períodos para comparar.</small>}</article>
      </div>}
    </section>

    <section className="store-report-section om-rise" id="conversao"><div><h2>Solicitações e vendas</h2><p>Movimento dos últimos {days} dias. Produtos ordenados por quantidade de vendas.</p></div>
      {!insights ? <ErrorNote retry>Não foi possível carregar solicitações e produtos do período.</ErrorNote> : <div className="health-grid om-stagger">
        <article className="health-card"><span>Fichas online que viraram solicitação</span><strong>{Number(insights.forms) ? pct(Number(insights.forms_converted) / Number(insights.forms)) : "—"}</strong><small>{insights.forms_converted} de {insights.forms} ficha(s)</small><Link className="button-secondary" href="/loja/fichas">Ver fichas online</Link></article>
        <article className="health-card"><span>Vendas por solicitação enviada</span><strong>{Number(insights.submitted) ? pct(Number(insights.sales) / Number(insights.submitted)) : "—"}</strong><small>{insights.sales} venda(s) e {insights.submitted} solicitações enviadas no período. São contagens por data do evento.</small></article>
        <article className="health-card"><span>Ticket médio no crediário</span><strong>{Number(insights.sales) ? formatCents(Number(insights.avg_ticket_cents)) : "—"}</strong><small>{Number(insights.sales) ? `Média de ${numbers.format(Number(insights.avg_installments))} parcelas por venda.` : "Nenhuma venda no período para calcular a média."}</small></article>
        <article className="health-card"><span>Produtos mais vendidos</span>{products.length ? <ol className="top-products">{products.map(item => <li key={item.product}><strong>{item.product}</strong><small>{item.count} venda(s) · {formatCents(Number(item.cents))}</small></li>)}</ol> : <small>Nenhuma venda no período.</small>}</article>
        <article className="health-card"><RankBars title="Pedidos por dia da semana" empty="Sem pedidos no período." rows={Object.keys(insights.by_weekday).length ? WEEKDAYS.map((day, index) => ({ key: day, label: day, value: Number(insights.by_weekday[index] ?? 0), display: `${Number(insights.by_weekday[index] ?? 0)} pedido(s)` })) : []} /></article>
      </div>}
    </section>

    {insights && <details className="ob-card rl-hours"><summary className="disclosure-button">Quando os pedidos chegam</summary><p className="ob-quiet">Pedidos por hora, horário de Brasília, últimos {days} dias.</p>
      {hours.length > 0
        ? <ul className="ob-hist rl-hist" role="img" aria-label={hours.map(([hour, count]) => `${hour} horas: ${count} pedidos`).join("; ")}>{hours.map(([hour, count], index) => <li key={hour} className={count === maxHour ? "is-on" : undefined} title={`${hour}h · ${count} pedido(s)`}><i className="om-grow-y" style={{ height: 4 + Math.round(count / maxHour * 90), animationDelay: `${index * 25}ms` }} />{hour}</li>)}</ul>
        : <p className="ob-quiet">Sem solicitações enviadas no período.</p>}
      {hours.length > 0 && <details className="report-chart-values"><summary className="disclosure-button">Ver quantidades por horário</summary><ul className="report-values">{hours.map(([hour, count]) => <li key={hour}><span>{hour}h</span><strong>{count} pedido(s)</strong></li>)}</ul></details>}
    </details>}
    <details className="ob-card rl-references" id="referencias"><summary className="disclosure-button">Referências de atendimento e do segmento</summary>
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
    </details>
  </div>;
}
