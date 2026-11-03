import Link from "next/link";
import { AlertTriangle, CheckCircle2, Clock3, ShoppingBag, TrendingDown, TrendingUp, Users } from "lucide-react";
import { ErrorNote, FilterChips } from "@/components/ui";
import { requireStoreCan } from "@/lib/store/context";
import { addDays } from "@/lib/ui/dates";
import { formatCents, todayInBrazil } from "@/lib/ui/labels";

type Period = { offset: number; submitted: number; approved: number; rejected: number; sales: number; sales_cents: number; avg_minutes: number | null };
type Insights = { forms: number; forms_converted: number; submitted: number; sales: number; avg_ticket_cents: number; avg_installments: number; top_products: { product: string; count: number; cents: number }[]; by_hour: Record<string, number>; by_weekday: Record<string, number> };
const WEEKDAYS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
type Health = { days: number; open_cents: number; overdue_cents: number; late_customers: number; periods: Period[] };

const pct = (value: number) => `${Math.round(value * 100)}%`;
const duration = (minutes: number | null) => minutes === null ? "—" : minutes < 60 ? `${minutes} min` : minutes < 1440 ? `${Math.round(minutes / 60)} h` : `${Math.round(minutes / 1440)} dia(s)`;

function Delta({ now, before, better = "up", format = (value: number) => String(value) }: { now: number; before: number; better?: "up" | "down"; format?: (value: number) => string }) {
  if (!before && !now) return <small className="health-delta">sem dados no período anterior</small>;
  const diff = now - before;
  const good = better === "up" ? diff >= 0 : diff <= 0;
  return <small className={`health-delta ${diff === 0 ? "" : good ? "is-good" : "is-bad"}`}>{diff === 0 ? "igual ao período anterior" : <>{diff > 0 ? <TrendingUp size={13} /> : <TrendingDown size={13} />} {diff > 0 ? "+" : ""}{format(diff)} vs. período anterior ({format(before)})</>}</small>;
}

/** Store portfolio health: approvals, analysis time, sales and delinquency compared with the previous period. */
export default async function StoreReportsPage({ searchParams }: { searchParams: Promise<{ dias?: string }> }) {
  const { client, storeId } = await requireStoreCan("financeiro");
  const requested = (await searchParams).dias;
  const days = ["30", "90", "180"].includes(requested ?? "") ? Number(requested) : 30;
  const [{ data, error }, { data: insightData }, { data: benchData }] = await Promise.all([
    client.rpc("store_benchmarks"),
    client.rpc("store_portfolio_health", { p_days: days }),
    client.rpc("store_insights", { p_days: days }),
  ]).then(([bench, health, insight]) => [health, insight, bench] as const);
  const bench = benchData as { segment: string | null; store_ticket_cents: number; segment_ticket_cents: number; store_approval: number | null; segment_approval: number | null; refusal_reasons: { reason: string; count: number }[] } | null;
  const insights = insightData as Insights | null;
  const hours = insights ? Object.entries(insights.by_hour).map(([hour, count]) => [Number(hour), Number(count)] as const).sort((a, b) => a[0] - b[0]) : [];
  const maxHour = Math.max(1, ...hours.map(([, count]) => count));
  const health = data as Health | null;
  const now = health?.periods.find((period) => Number(period.offset) === 0);
  const before = health?.periods.find((period) => Number(period.offset) === 1);
  const rate = (period?: Period) => period && period.approved + period.rejected ? period.approved / (period.approved + period.rejected) : 0;
  // Form filling time at the counter (draft created -> sent), last 90 days.
  const { data: filled } = await client.from("applications").select("created_at, submitted_at").eq("store_id", storeId)
    .not("submitted_at", "is", null).gte("created_at", `${addDays(todayInBrazil(), -90)}T00:00:00-03:00`).limit(5000);
  // Over 24 h means a draft resumed another day (or a resubmission): left out so it does not skew the average.
  const fillMinutes = (filled ?? []).map((row) => (Date.parse(row.submitted_at!) - Date.parse(row.created_at)) / 60000).filter((minutes) => minutes >= 0 && minutes <= 1440);
  const avgFill = fillMinutes.length ? Math.round(fillMinutes.reduce((sum, value) => sum + value, 0) / fillMinutes.length) : null;
  const delinquency = health && health.open_cents ? health.overdue_cents / health.open_cents : 0;

  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Área da loja</p><h1>Saúde da carteira</h1><p>Como estão as vendas no crediário, as aprovações e os pagamentos dos clientes da loja.</p></div></div>
    <FilterChips active={String(days)} items={[{ key: "30", label: "30 dias", href: "/loja/relatorios" }, { key: "90", label: "90 dias", href: "/loja/relatorios?dias=90" }, { key: "180", label: "180 dias", href: "/loja/relatorios?dias=180" }]} />
    {error || !health || !now || !before ? <ErrorNote>Não foi possível calcular os indicadores.</ErrorNote> : <>
      <h2 className="mb-2 mt-1 text-[16px] font-bold">Resultado do período</h2>
      <section className="health-grid">
        <article className="health-card"><span><ShoppingBag size={16} /> Vendas no período</span><strong>{formatCents(Number(now.sales_cents))}</strong><small>{now.sales} venda(s)</small><Delta now={Number(now.sales_cents)} before={Number(before.sales_cents)} format={(value) => formatCents(value)} /></article>
        <article className="health-card"><span><CheckCircle2 size={16} /> Taxa de aprovação</span><strong>{now.approved + now.rejected ? pct(rate(now)) : "—"}</strong><small>{now.approved} aprovada(s) · {now.rejected} recusada(s) de {now.submitted} enviada(s)</small><Delta now={Math.round(rate(now) * 100)} before={Math.round(rate(before) * 100)} format={(value) => `${value} ponto(s)`} /></article>
        <article className="health-card"><span><Clock3 size={16} /> Tempo médio de análise</span><strong>{duration(now.avg_minutes === null ? null : Number(now.avg_minutes))}</strong><small>do envio até a primeira resposta</small>{now.avg_minutes !== null && before.avg_minutes !== null && <Delta now={Number(now.avg_minutes)} before={Number(before.avg_minutes)} better="down" format={(value) => duration(Math.abs(value))} />}</article>
        <article className={`health-card ${delinquency > 0.1 ? "is-bad" : ""}`}><span><AlertTriangle size={16} /> Inadimplência</span><strong>{pct(delinquency)}</strong><small>{formatCents(Number(health.overdue_cents))} vencido de {formatCents(Number(health.open_cents))} em aberto</small>{Number(health.overdue_cents) > 0 && <Link className="table-link" href="/loja/clientes?filtro=atraso">Ver clientes em atraso</Link>}</article>
        <article className="health-card"><span><Clock3 size={16} /> Tempo médio de preenchimento</span><strong>{duration(avgFill)}</strong><small>da abertura da ficha ao envio · {fillMinutes.length} ficha(s) nos últimos 90 dias</small></article>
        <article className="health-card"><span><Users size={16} /> Clientes com atraso</span><strong>{health.late_customers}</strong><small>a CredMaisPay já está cobrando</small>{health.late_customers > 0 && <Link className="table-link" href="/loja/clientes?filtro=atraso">Ver quem são</Link>}</article>
      </section>
      {insights && <h2 className="mb-2 mt-4 text-[16px] font-bold">Do contato à venda</h2>}
      {insights && <section className="health-grid">
        <article className="health-card"><span>Fichas online que viraram solicitação</span><strong>{insights.forms ? `${Math.round(Number(insights.forms_converted) / Number(insights.forms) * 100)}%` : "—"}</strong><small>{insights.forms_converted} de {insights.forms} ficha(s)</small><Link className="table-link" href="/loja/fichas">Ver fichas online</Link></article>
        <article className="health-card"><span>Solicitação → venda</span><strong>{insights.submitted ? `${Math.round(Number(insights.sales) / Number(insights.submitted) * 100)}%` : "—"}</strong><small>{insights.sales} venda(s) de {insights.submitted} enviada(s)</small></article>
        <article className="health-card"><span>Ticket médio no crediário</span><strong>{formatCents(Number(insights.avg_ticket_cents))}</strong><small>em média {String(insights.avg_installments).replace(".", ",")} parcelas</small></article>
        <article className="health-card"><span>Produtos mais vendidos</span>{insights.top_products.length ? <ol className="top-products">{insights.top_products.map((item) => <li key={item.product}><strong>{item.product}</strong> · {item.count} venda(s) · {formatCents(Number(item.cents))}</li>)}</ol> : <small>Nenhuma venda no período.</small>}</article>
        <article className="health-card"><span>Horários com mais pedidos</span>{hours.length ? <div className="hour-bars">{hours.map(([hour, count]) => <div key={hour} title={`${count} pedido(s)`}><span style={{ height: `${Math.round(count / maxHour * 100)}%` }} /><small>{hour}h</small></div>)}</div> : <small>Sem pedidos no período.</small>}</article>
        <article className="health-card"><span>Dias da semana</span><small>{Object.keys(insights.by_weekday).length ? Object.entries(insights.by_weekday).sort((a, b) => Number(b[1]) - Number(a[1])).map(([day, count]) => `${WEEKDAYS[Number(day)]}: ${count}`).join(" · ") : "Sem pedidos no período."}</small></article>
      </section>}
      {bench && <h2 className="mb-2 mt-4 text-[16px] font-bold">Comparação com lojas do mesmo tipo</h2>}
      {bench && <section className="health-grid">
        <article className="health-card"><span>Ticket médio vs. segmento</span><strong>{formatCents(Number(bench.store_ticket_cents))}</strong><small>média das lojas do segmento: {formatCents(Number(bench.segment_ticket_cents))} (90 dias)</small></article>
        <article className="health-card"><span>Aprovação vs. segmento</span><strong>{bench.store_approval === null ? "—" : `${Math.round(Number(bench.store_approval) * 100)}%`}</strong><small>segmento: {bench.segment_approval === null ? "—" : `${Math.round(Number(bench.segment_approval) * 100)}%`} (90 dias)</small></article>
        <article className="health-card"><span>Motivos de recusa da loja</span>{bench.refusal_reasons.length ? <ol className="top-products">{bench.refusal_reasons.map((row) => <li key={row.reason}>{row.reason} · {Number(row.count)}x</li>)}</ol> : <small>Nenhuma recusa nos últimos 6 meses.</small>}</article>
      </section>}
      <p className="page-footnote">Comparação: últimos {days} dias contra os {days} dias anteriores. Inadimplência = parcelas vencidas e não pagas sobre o total em aberto hoje.</p>
    </>}
  </div>;
}
