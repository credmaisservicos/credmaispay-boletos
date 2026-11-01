import { AlertTriangle, CheckCircle2, Clock3, ShoppingBag, TrendingDown, TrendingUp, Users } from "lucide-react";
import { ErrorNote, FilterChips } from "@/components/ui";
import { requireStore } from "@/lib/store/context";
import { formatCents } from "@/lib/ui/labels";

type Period = { offset: number; submitted: number; approved: number; rejected: number; sales: number; sales_cents: number; avg_minutes: number | null };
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
  const { client } = await requireStore();
  const days = ["30", "90", "180"].includes((await searchParams).dias ?? "") ? Number((await searchParams).dias) : 30;
  const { data, error } = await client.rpc("store_portfolio_health", { p_days: days });
  const health = data as Health | null;
  const now = health?.periods.find((period) => Number(period.offset) === 0);
  const before = health?.periods.find((period) => Number(period.offset) === 1);
  const rate = (period?: Period) => period && period.approved + period.rejected ? period.approved / (period.approved + period.rejected) : 0;
  const delinquency = health && health.open_cents ? health.overdue_cents / health.open_cents : 0;

  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Área da loja</p><h1>Saúde da carteira</h1><p>Como estão as vendas no crediário, as aprovações e os pagamentos dos clientes da loja.</p></div></div>
    <FilterChips active={String(days)} items={[{ key: "30", label: "30 dias", href: "/loja/relatorios" }, { key: "90", label: "90 dias", href: "/loja/relatorios?dias=90" }, { key: "180", label: "180 dias", href: "/loja/relatorios?dias=180" }]} />
    {error || !health || !now || !before ? <ErrorNote>Não foi possível calcular os indicadores.</ErrorNote> : <>
      <section className="health-grid">
        <article className="health-card"><span><ShoppingBag size={16} /> Vendas no período</span><strong>{formatCents(Number(now.sales_cents))}</strong><small>{now.sales} venda(s)</small><Delta now={Number(now.sales_cents)} before={Number(before.sales_cents)} format={(value) => formatCents(value)} /></article>
        <article className="health-card"><span><CheckCircle2 size={16} /> Taxa de aprovação</span><strong>{now.approved + now.rejected ? pct(rate(now)) : "—"}</strong><small>{now.approved} aprovada(s) · {now.rejected} recusada(s) de {now.submitted} enviada(s)</small><Delta now={Math.round(rate(now) * 100)} before={Math.round(rate(before) * 100)} format={(value) => `${value} p.p.`} /></article>
        <article className="health-card"><span><Clock3 size={16} /> Tempo médio de análise</span><strong>{duration(now.avg_minutes === null ? null : Number(now.avg_minutes))}</strong><small>do envio até a primeira resposta</small>{now.avg_minutes !== null && before.avg_minutes !== null && <Delta now={Number(now.avg_minutes)} before={Number(before.avg_minutes)} better="down" format={(value) => duration(Math.abs(value))} />}</article>
        <article className={`health-card ${delinquency > 0.1 ? "is-bad" : ""}`}><span><AlertTriangle size={16} /> Inadimplência</span><strong>{pct(delinquency)}</strong><small>{formatCents(Number(health.overdue_cents))} vencido de {formatCents(Number(health.open_cents))} em aberto</small></article>
        <article className="health-card"><span><Users size={16} /> Clientes com atraso</span><strong>{health.late_customers}</strong><small>a CredMaisPay já está cobrando</small></article>
      </section>
      <p className="page-footnote">Comparação: últimos {days} dias contra os {days} dias anteriores. Inadimplência = parcelas vencidas e não pagas sobre o total em aberto hoje.</p>
    </>}
  </div>;
}
