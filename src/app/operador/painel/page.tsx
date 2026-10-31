import Link from "next/link";
import { Banknote, CheckCircle2, Clock3, TrendingUp } from "lucide-react";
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
  const { data, error } = await client.rpc("operator_dashboard", { p_since: since });
  const rows = ((data ?? []) as StoreRow[]).map((row) => Object.fromEntries(Object.entries(row).map(([key, value]) => [key, typeof value === "string" && /_cents$|^(applications|approved|rejected|cancelled|sales)$/.test(key) ? Number(value) : value])) as StoreRow);
  const total = (key: keyof StoreRow) => rows.reduce((sum, row) => sum + Number(row[key] ?? 0), 0);
  const decided = total("approved") + total("rejected");
  const reviewed = rows.filter((row) => row.avg_review_minutes != null && row.applications > 0);
  const avgReview = reviewed.length
    ? reviewed.reduce((sum, row) => sum + Number(row.avg_review_minutes) * row.applications, 0) / reviewed.reduce((sum, row) => sum + row.applications, 0)
    : null;

  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Painel do operador</p><h1>Painel gerencial</h1><p>Propostas, vendas e recebimentos desde {formatDay(since)}. Saldos em aberto e repasses a enviar são atuais.</p></div></div>
    <FilterChips active={period.key} items={PERIODS.map((item) => ({ key: item.key, label: item.label, href: `/operador/painel?periodo=${item.key}` }))} />
    {error && <ErrorNote>Não foi possível carregar o painel. Atualize a página.</ErrorNote>}

    <section className="metric-grid mt-3" aria-label="Indicadores do período">
      <Metric label="Taxa de aprovação" value={percent(total("approved"), decided)} note={`${total("approved")} aprovadas · ${total("rejected")} recusadas · ${total("applications")} recebidas`} icon={<CheckCircle2 size={16} />} accent />
      <Metric label="Tempo médio de análise" value={minutes(avgReview)} note="do envio à primeira decisão" icon={<Clock3 size={16} />} />
      <Metric label="Vendido" value={formatCents(total("sold_cents"))} note={`${total("sales")} venda(s) concluída(s)`} icon={<TrendingUp size={16} />} />
      <Metric label="Recebido pela CredMaisPay" value={formatCents(total("received_cents"))} note={`retido pela CredMaisPay (acréscimo + comissão): ${formatCents(total("credmais_share_cents"))}`} icon={<Banknote size={16} />} />
    </section>
    <section className="metric-grid" aria-label="Saldos atuais">
      <Metric label="Em aberto (parcelas)" value={formatCents(total("open_cents"))} note="todas as lojas" icon={<Clock3 size={16} />} href="/operador/cobrancas" />
      <Metric label="Vencido" value={formatCents(total("overdue_cents"))} note={`${percent(total("overdue_cents"), total("open_cents"))} do saldo em aberto`} icon={<Clock3 size={16} />} href="/operador/vencidas" />
      <Metric label="Repasses a enviar" value={formatCents(total("payout_pending_cents"))} note="pendentes, em processamento ou com falha" icon={<Banknote size={16} />} href="/operador/repasses" />
      <Metric label="Repassado no período" value={formatCents(total("payout_completed_cents"))} note="concluídos" icon={<CheckCircle2 size={16} />} href="/operador/repasses?filtro=concluidos" />
    </section>

    <section className="panel">
      <div className="panel-header"><div><h2>Por loja</h2><p>{period.label}</p></div><span className="count-pill">{rows.length}</span></div>
      {!error && rows.length === 0 && <p className="empty-state">Nenhuma loja cadastrada.</p>}
      {rows.length > 0 && <div className="overflow-x-auto px-3 pb-3"><table className="data-table min-w-[1100px]">
        <thead><tr><th>Loja</th><th>Propostas</th><th>Aprovação</th><th>Análise média</th><th>Vendas</th><th>Vendido</th><th>Recebido</th><th>Em aberto</th><th>Vencido</th><th>A repassar</th></tr></thead>
        <tbody>{rows.map((row) => <tr key={row.store_id}>
          <td><Link href={`/operador/lojas/${row.store_id}`} className="row-title">{row.store_name}</Link>{!row.store_active && <small>Suspensa</small>}</td>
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
