import Link from "next/link";
import { Banknote, CheckCircle2, Clock3, Download, TrendingUp } from "lucide-react";
import { selectAllPages, selectByIds } from "@/lib/queries/batch";
import { ErrorNote, FilterChips, Metric } from "@/components/ui";
import { requireOperator } from "@/lib/operator/context";
import { addDays } from "@/lib/ui/dates";
import { formatCents, formatDay, todayInBrazil } from "@/lib/ui/labels";

type StoreRow = {
  store_id: string; store_name: string; store_active: boolean;
  applications: number; approved: number; rejected: number; cancelled: number; avg_review_minutes: number | null;
  sales: number; sold_cents: number; received_cents: number; credmais_share_cents: number;
  open_cents: number; overdue_cents: number; payout_pending_cents: number; payout_completed_cents: number;
};

const PERIODS = [
  { key: "30", label: "Últimos 30 dias", days: 30 },
  { key: "90", label: "90 dias", days: 90 },
  { key: "365", label: "12 meses", days: 365 },
] as const;

const percent = (part: number, total: number) => (total ? `${Math.round(part / total * 1000) / 10}%`.replace(".", ",") : "—");
const minutes = (value: number | null) => value == null ? "—" : value < 60 ? `${Math.round(value)} min` : `${Math.round(value / 6) / 10} h`.replace(".", ",");

export default async function OperatorDashboardPage({ searchParams }: { searchParams: Promise<{ periodo?: string }> }) {
  const { client } = await requireOperator();
  const params = await searchParams;
  const period = PERIODS.find((item) => item.key === params.periodo) ?? PERIODS[0];
  const since = addDays(todayInBrazil(), -period.days);
  // All aggregation happens in the database function (responses are capped at max_rows).
  const previousSince = addDays(since, -period.days);
  const [{ data, error }, { data: wider }, { data: decisions }, { data: team }] = await Promise.all([
    client.rpc("operator_dashboard", { p_since: since }),
    // Previous period = (since - days .. since): the wider window minus the current one.
    client.rpc("operator_dashboard", { p_since: previousSince }),
    selectAllPages<{ operator_id: string; application_id: string; created_at: string }>((from, to) => client.from("application_decisions").select("operator_id, application_id, created_at").gte("created_at", `${since}T00:00:00-03:00`).order("id").range(from, to)),
    client.rpc("operator_team"),
  ]);
  const rows = ((data ?? []) as StoreRow[]).map((row) => Object.fromEntries(Object.entries(row).map(([key, value]) => [key, typeof value === "string" && /_cents$|^(applications|approved|rejected|cancelled|sales)$/.test(key) ? Number(value) : value])) as StoreRow);
  const total = (key: keyof StoreRow) => rows.reduce((sum, row) => sum + Number(row[key] ?? 0), 0);
  const widerTotal = (key: keyof StoreRow) => ((wider ?? []) as StoreRow[]).reduce((sum, row) => sum + Number(row[key] ?? 0), 0);
  const previous = (key: keyof StoreRow) => widerTotal(key) - total(key);
  const delta = (key: keyof StoreRow, money = false) => {
    const before = previous(key), now = total(key);
    if (!before && !now) return "sem movimento nos dois períodos";
    const diff = now - before;
    const label = money ? formatCents(Math.abs(diff)) : String(Math.abs(diff));
    return `${diff >= 0 ? "+" : "−"}${label} vs. período anterior`;
  };
  // Analysis time per operator: first decision of each request minus its submission.
  const firstDecision = new Map<string, { operator: string; at: string }>();
  for (const row of [...(decisions ?? [])].sort((a, b) => a.created_at.localeCompare(b.created_at))) if (!firstDecision.has(row.application_id)) firstDecision.set(row.application_id, { operator: row.operator_id, at: row.created_at });
  const { data: submitted } = await selectByIds<{ id: string; submitted_at: string | null; created_at: string }>(client, "applications", "id, submitted_at, created_at", [...firstDecision.keys()]);
  const perOperator = new Map<string, { count: number; minutes: number }>();
  for (const app of submitted) {
    const decision = firstDecision.get(app.id)!;
    const minutesTaken = (Date.parse(decision.at) - Date.parse(app.submitted_at ?? app.created_at)) / 60000;
    if (minutesTaken < 0) continue;
    const current = perOperator.get(decision.operator) ?? { count: 0, minutes: 0 };
    perOperator.set(decision.operator, { count: current.count + 1, minutes: current.minutes + minutesTaken });
  }
  const operatorEmail = new Map(((team ?? []) as { user_id: string; email: string }[]).map((row) => [row.user_id, row.email]));
  const operatorRows = [...perOperator.entries()].map(([id, value]) => ({ id, name: operatorEmail.get(id) ?? "Operador", count: value.count, avg: value.minutes / value.count })).sort((a, b) => b.count - a.count);
  const bySales = [...rows].filter((row) => row.sold_cents > 0).sort((a, b) => b.sold_cents - a.sold_cents).slice(0, 5);
  const byOverdue = [...rows].filter((row) => row.open_cents > 0).sort((a, b) => b.overdue_cents / b.open_cents - a.overdue_cents / a.open_cents).slice(0, 5);
  const decided = total("approved") + total("rejected");
  const reviewed = rows.filter((row) => row.avg_review_minutes != null && row.applications > 0);
  const avgReview = reviewed.length
    ? reviewed.reduce((sum, row) => sum + Number(row.avg_review_minutes) * row.applications, 0) / reviewed.reduce((sum, row) => sum + row.applications, 0)
    : null;

  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Painel do operador</p><h1>Painel gerencial</h1><p>Propostas, vendas e recebimentos desde {formatDay(since)}. Saldos em aberto e repasses a enviar são atuais.</p></div></div>
    <div className="mb-1 flex flex-wrap items-center justify-between gap-2"><FilterChips active={period.key} items={PERIODS.map((item) => ({ key: item.key, label: item.label, href: `/operador/painel?periodo=${item.key}` }))} /><a className="button-secondary" href={`/operador/painel/exportar?periodo=${period.key}`}><Download size={14} /> Exportar CSV</a></div>
    {error && <ErrorNote>Não foi possível carregar o painel. Atualize a página.</ErrorNote>}

    <section className="metric-grid mt-3" aria-label="Indicadores do período">
      <Metric label="Taxa de aprovação" value={percent(total("approved"), decided)} note={`${total("approved")} aprovadas · ${total("rejected")} recusadas · ${total("applications")} recebidas (${delta("applications")})`} icon={<CheckCircle2 size={16} />} accent />
      <Metric label="Tempo médio de análise" value={minutes(avgReview)} note="do envio à primeira decisão" icon={<Clock3 size={16} />} />
      <Metric label="Vendido" value={formatCents(total("sold_cents"))} note={`${total("sales")} venda(s) · ${delta("sold_cents", true)}`} icon={<TrendingUp size={16} />} />
      <Metric label="Recebido pela CredMaisPay" value={formatCents(total("received_cents"))} note={`retido pela CredMaisPay (acréscimo + comissão): ${formatCents(total("credmais_share_cents"))}`} icon={<Banknote size={16} />} />
    </section>
    <section className="metric-grid" aria-label="Saldos atuais">
      <Metric label="Em aberto (parcelas)" value={formatCents(total("open_cents"))} note="todas as lojas" icon={<Clock3 size={16} />} href="/operador/cobrancas" />
      <Metric label="Vencido" value={formatCents(total("overdue_cents"))} note={`${percent(total("overdue_cents"), total("open_cents"))} do saldo em aberto`} icon={<Clock3 size={16} />} href="/operador/vencidas" />
      <Metric label="Repasses a enviar" value={formatCents(total("payout_pending_cents"))} note="pendentes, em processamento ou com falha" icon={<Banknote size={16} />} href="/operador/repasses" />
      <Metric label="Repassado no período" value={formatCents(total("payout_completed_cents"))} note="concluídos" icon={<CheckCircle2 size={16} />} href="/operador/repasses?filtro=concluidos" />
    </section>

    <div className="settings-columns mb-3">
      <section className="panel">
        <div className="panel-header"><div><h2>Análise por operador</h2><p>Primeira decisão de cada solicitação no período</p></div><span className="count-pill">{operatorRows.length}</span></div>
        {operatorRows.length === 0 ? <p className="empty-state">Nenhuma decisão no período.</p> : <ul className="action-list">{operatorRows.map((row) => <li key={row.id} className="action-item"><div className="min-w-0"><strong>{row.name}</strong><small>{row.count} decisão(ões)</small></div><strong className="shrink-0">{minutes(row.avg)}</strong></li>)}</ul>}
      </section>
      <section className="panel">
        <div className="panel-header"><div><h2>Ranking de lojas</h2><p>Mais vendas no período e maior atraso na carteira atual</p></div></div>
        <div className="grid gap-2 px-3 pb-3 sm:grid-cols-2">
          <ol className="ranking-list">{bySales.map((row, index) => <li key={row.store_id}><span>{index + 1}</span><Link href={`/operador/lojas/${row.store_id}`}>{row.store_name}</Link><strong>{formatCents(row.sold_cents)}</strong></li>)}{bySales.length === 0 && <li className="text-muted">Sem vendas.</li>}</ol>
          <ol className="ranking-list is-bad">{byOverdue.map((row, index) => <li key={row.store_id}><span>{index + 1}</span><Link href={`/operador/lojas/${row.store_id}`}>{row.store_name}</Link><strong>{percent(row.overdue_cents, row.open_cents)}</strong></li>)}{byOverdue.length === 0 && <li className="text-muted">Sem carteira.</li>}</ol>
        </div>
      </section>
    </div>

    <section className="panel">
      <div className="panel-header"><div><h2>Por loja</h2><p>{period.label}</p></div><span className="count-pill">{rows.length}</span></div>
      {!error && rows.length === 0 && <p className="empty-state">Nenhuma loja cadastrada.</p>}
      {rows.length > 0 && <div className="overflow-x-auto px-3 pb-3"><table className="data-table min-w-[1100px]">
        <thead><tr><th>Loja</th><th>Propostas</th><th>Aprovação</th><th>Análise média</th><th>Vendas</th><th>Vendido</th><th>Recebido</th><th>Em aberto</th><th>Vencido</th><th>A repassar</th></tr></thead>
        <tbody>{rows.map((row) => <tr key={row.store_id}>
          <td><Link href={`/operador/lojas/${row.store_id}`} className="row-title">{row.store_name}</Link>{!row.store_active && <small>Suspensa</small>}
            <small className="md:!hidden">Vendido <strong>{formatCents(row.sold_cents)}</strong> · vencido {formatCents(row.overdue_cents)} · aprovação {percent(row.approved, row.approved + row.rejected)}</small></td>
          <td>{row.applications}<small>{row.cancelled ? `${row.cancelled} cancelada(s)` : ""}</small></td>
          <td>{percent(row.approved, row.approved + row.rejected)}<small>{row.approved} / {row.approved + row.rejected}</small></td>
          <td>{minutes(row.avg_review_minutes)}</td>
          <td>{row.sales}</td>
          <td className="font-bold">{formatCents(row.sold_cents)}</td>
          <td>{formatCents(row.received_cents)}<small>retido {formatCents(row.credmais_share_cents)}</small></td>
          <td>{formatCents(row.open_cents)}</td>
          <td className={row.overdue_cents ? "font-semibold text-[var(--bad)]" : ""}>{formatCents(row.overdue_cents)}<small>{percent(row.overdue_cents, row.open_cents)}</small></td>
          <td>{formatCents(row.payout_pending_cents)}</td>
        </tr>)}</tbody>
      </table></div>}
    </section>
    <p className="page-footnote">Aprovação = aprovadas ÷ (aprovadas + recusadas) entre as propostas recebidas no período. Recebido inclui entradas e parcelas pagas no período; o valor retido é a parte que não vai para a loja (acréscimo das parcelas + comissão sobre o produto).</p>
  </div>;
}
