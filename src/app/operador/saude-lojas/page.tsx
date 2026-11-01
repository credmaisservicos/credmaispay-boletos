import Link from "next/link";
import { AlertTriangle, TrendingDown, TrendingUp } from "lucide-react";
import { ErrorNote, FilterChips } from "@/components/ui";
import { requireOperator } from "@/lib/operator/context";
import { formatCents } from "@/lib/ui/labels";

type Row = { store_id: string; name: string; segment: string | null; sales_now: number; sales_cents_now: number; sales_before: number; sales_cents_before: number; approved: number; rejected: number; open_cents: number; overdue_cents: number; overdue_before_ratio: number | null };

/** Every store at a glance: sales trend, approval and delinquency, with an alert when it gets worse. */
export default async function StoresHealthPage({ searchParams }: { searchParams: Promise<{ dias?: string }> }) {
  const { client } = await requireOperator();
  const daysParam = (await searchParams).dias;
  const days = ["30", "90"].includes(daysParam ?? "") ? Number(daysParam) : 30;
  const [{ data, error }, { data: goalRows }] = await Promise.all([client.rpc("stores_health", { p_days: days }), client.rpc("operator_store_goals", { p_month: null })]);
  const goals = new Map(((goalRows ?? []) as { store_id: string; target_cents: number; sold_cents: number }[]).map((row) => [row.store_id, row]));
  const rows = ((data ?? []) as Row[]).map((row) => {
    const overdue = Number(row.open_cents) ? Number(row.overdue_cents) / Number(row.open_cents) : 0;
    const before = row.overdue_before_ratio === null ? null : Number(row.overdue_before_ratio);
    const decided = Number(row.approved) + Number(row.rejected);
    return { ...row, overdue, before, approval: decided ? Number(row.approved) / decided : null, worse: overdue >= 0.1 || (before !== null && overdue - before >= 0.05) };
  });
  const alerts = rows.filter((row) => row.worse);

  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Lojas</p><h1>Saúde das lojas</h1><p>Vendas, aprovação e inadimplência de cada loja, comparando com o período anterior.</p></div></div>
    <FilterChips active={String(days)} items={[{ key: "30", label: "30 dias", href: "/operador/saude-lojas" }, { key: "90", label: "90 dias", href: "/operador/saude-lojas?dias=90" }]} />
    {alerts.length > 0 && <div className="form-error mb-4" role="alert"><AlertTriangle size={14} className="mr-1 inline" />{alerts.length} loja(s) com inadimplência acima de 10% ou piorando: {alerts.map((row) => row.name).join(", ")}.</div>}
    {error && <ErrorNote>Não foi possível calcular a saúde das lojas.</ErrorNote>}
    <section className="panel"><div className="overflow-x-auto px-3 pb-3"><table className="data-table min-w-[920px]">
      <thead><tr><th>Loja</th><th>Vendas ({days}d)</th><th>Tendência</th><th>Aprovação</th><th>Em aberto</th><th>Inadimplência</th><th>Meta do mês</th></tr></thead>
      <tbody>{rows.map((row) => {
        const diff = Number(row.sales_cents_now) - Number(row.sales_cents_before);
        const goal = goals.get(row.store_id);
        return <tr key={row.store_id} className={row.worse ? "is-priority" : ""}>
          <td><Link className="row-title" href={`/operador/lojas/${row.store_id}`}>{row.name}</Link><small>{row.segment ?? ""}</small></td>
          <td>{formatCents(Number(row.sales_cents_now))}<small>{row.sales_now} venda(s)</small></td>
          <td>{diff === 0 ? <small>estável</small> : <span className={diff > 0 ? "text-[var(--good)]" : "text-[var(--bad)]"}>{diff > 0 ? <TrendingUp size={13} className="inline" /> : <TrendingDown size={13} className="inline" />} {formatCents(Math.abs(diff))}</span>}</td>
          <td>{row.approval === null ? "—" : `${Math.round(row.approval * 100)}%`}<small>{row.approved} aprov. · {row.rejected} recus.</small></td>
          <td>{formatCents(Number(row.open_cents))}</td>
          <td><strong className={row.overdue >= 0.1 ? "text-[var(--bad)]" : ""}>{Math.round(row.overdue * 1000) / 10}%</strong><small>{row.before === null ? "sem histórico" : `antes ${Math.round(row.before * 1000) / 10}%`}</small></td>
          <td>{goal ? <>{Math.round(Number(goal.sold_cents) / Number(goal.target_cents) * 100)}%<small>{formatCents(Number(goal.sold_cents))} de {formatCents(Number(goal.target_cents))}</small></> : <small>sem meta</small>}</td>
        </tr>;
      })}</tbody>
    </table></div></section>
  </div>;
}
