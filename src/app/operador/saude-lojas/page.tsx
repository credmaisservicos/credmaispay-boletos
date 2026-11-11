import Link from "next/link";
import { AlertTriangle, TrendingDown, TrendingUp } from "lucide-react";
import { ErrorNote, PeriodFilter } from "@/components/ui";
import { requireOperator } from "@/lib/operator/context";
import { STORE_SEGMENTS } from "@/lib/store/registration";
import { formatCents } from "@/lib/ui/labels";

type Row = { store_id: string; name: string; segment: string | null; sales_now: number; sales_cents_now: number; sales_before: number; sales_cents_before: number; approved: number; rejected: number; open_cents: number; overdue_cents: number; overdue_before_ratio: number | null };

/** Every store at a glance: sales trend, approval and delinquency, with an alert when it gets worse. */
export default async function StoresHealthPage({ searchParams }: { searchParams: Promise<{ periodo?: string; ordem?: string; direcao?: string }> }) {
  const { client } = await requireOperator();
  const { periodo: daysParam, ordem, direcao } = await searchParams;
  const days = ["30", "90"].includes(daysParam ?? "") ? Number(daysParam) : 30;
  const [{ data, error }, { data: goalRows }] = await Promise.all([client.rpc("stores_health", { p_days: days }), client.rpc("operator_store_goals", { p_month: null })]);
  const goals = new Map(((goalRows ?? []) as { store_id: string; target_cents: number; sold_cents: number }[]).map((row) => [row.store_id, row]));
  const rows = ((data ?? []) as Row[]).map((row) => {
    const overdue = Number(row.open_cents) ? Number(row.overdue_cents) / Number(row.open_cents) : 0;
    const before = row.overdue_before_ratio === null ? null : Number(row.overdue_before_ratio);
    const decided = Number(row.approved) + Number(row.rejected);
    return { ...row, overdue, before, approval: decided ? Number(row.approved) / decided : null, worse: overdue >= 0.1 || (before !== null && overdue - before >= 0.05) };
  });
  // Without a valid column the database order stays.
  const SORTS: Record<string, (row: (typeof rows)[number]) => number> = { vendas: (row) => Number(row.sales_cents_now), aprovacao: (row) => row.approval ?? -1, aberto: (row) => Number(row.open_cents), inadimplencia: (row) => row.overdue };
  const order = typeof ordem === "string" && Object.hasOwn(SORTS, ordem) ? ordem : "";
  const direction = direcao === "asc" ? "asc" : "desc";
  if (order) rows.sort((a, b) => (direction === "asc" ? 1 : -1) * (SORTS[order](a) - SORTS[order](b)));
  const query = (extra: Record<string, string>) => `/operador/saude-lojas${new URLSearchParams(extra).size ? `?${new URLSearchParams(extra)}` : ""}`;
  const sortTh = (key: string, label: string) => <th aria-sort={order === key ? direction === "asc" ? "ascending" : "descending" : undefined}><Link className="table-link" href={query({ periodo: String(days), ordem: key, direcao: order === key && direction === "desc" ? "asc" : "desc" })}>{label}{order === key ? direction === "asc" ? " ↑" : " ↓" : ""}</Link></th>;
  const alerts = rows.filter((row) => row.worse);
  // Same-segment comparison: totals per segment, so each store can be read against its peers.
  const segments = [...rows.reduce((map, row) => {
    const key = row.segment ?? "";
    const entry = map.get(key) ?? { key, stores: 0, sales: 0, approved: 0, rejected: 0, open: 0, overdue: 0 };
    entry.stores += 1; entry.sales += Number(row.sales_cents_now); entry.approved += Number(row.approved); entry.rejected += Number(row.rejected);
    entry.open += Number(row.open_cents); entry.overdue += Number(row.overdue_cents);
    return map.set(key, entry);
  }, new Map<string, { key: string; stores: number; sales: number; approved: number; rejected: number; open: number; overdue: number }>()).values()].sort((a, b) => b.sales - a.sales);
  const segmentOf = new Map(segments.map((entry) => [entry.key, entry]));
  const segmentLabel = (key: string | null) => key ? STORE_SEGMENTS[key] ?? key : "Sem segmento";
  const ratio = (part: number, total: number) => total ? `${String(Math.round(part / total * 1000) / 10).replace(".", ",")}%` : "—";

  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Resultados</p><h1>Saúde das lojas</h1><p>Vendas, aprovação e inadimplência de cada loja, comparando com o período anterior.</p></div></div>
    <PeriodFilter path="/operador/saude-lojas" params={order ? { ordem: order, direcao: direction } : {}} active={String(days)} options={[{ key: "30", label: "30 dias" }, { key: "90", label: "90 dias" }]} />
    {alerts.length > 0 && <div className="form-error mb-4" role="alert"><AlertTriangle size={14} className="mr-1 inline" />{alerts.length} loja(s) com inadimplência acima de 10% ou piorando: {alerts.map((row) => row.name).join(", ")}.</div>}
    {error && <ErrorNote>Não foi possível calcular a saúde das lojas.</ErrorNote>}
    {!error && rows.length === 0 && <p className="empty-state">Nenhuma loja ativa para comparar ainda.</p>}
    {rows.length > 0 && (() => {
      const maxSales = Math.max(1, ...rows.map((row) => Number(row.sales_cents_now)));
      const maxLate = Math.max(.2, ...rows.map((row) => row.overdue));
      const seen = new Map<string, number>();
      const spot = (row: (typeof rows)[number]) => { const left = 8 + Number(row.sales_cents_now) / maxSales * 84, bottom = 16 + Math.min(1, row.overdue / maxLate) * 70; const key = `${Math.round(left / 4)}:${Math.round(bottom / 4)}`; const index = seen.get(key) ?? 0; seen.set(key, index + 1); return { left, bottom: bottom + index * 9 }; };
      return <section className="panel risk-matrix" aria-labelledby="risk-title"><div className="panel-header"><div><h2 id="risk-title">Matriz de risco</h2><p>Cada ponto é uma loja: mais à direita vende mais, mais acima atrasa mais ({days} dias).</p></div></div>
        <div className="risk-plot" role="img" aria-label={rows.map((row) => `${row.name}: vendas ${formatCents(Number(row.sales_cents_now))}, inadimplência ${Math.round(row.overdue * 100)}%`).join("; ")}>
          <span className="risk-q is-tl">Atenção<small>pouca venda, muito atraso</small></span><span className="risk-q is-tr">Crescer com cuidado<small>vende bem, atraso alto</small></span><span className="risk-q is-bl">Desenvolver<small>pouca venda, em dia</small></span><span className="risk-q is-br">Estrelas<small>vende bem, em dia</small></span>
          {rows.map((row) => <Link key={row.store_id} href={`/operador/lojas/${row.store_id}`} className={`risk-dot${row.overdue >= .1 ? " is-bad" : ""}`} style={(({ left, bottom }) => ({ left: `${left}%`, bottom: `${bottom}%` }))(spot(row))} data-tip={`${row.name}\n${formatCents(Number(row.sales_cents_now))} · ${Math.round(row.overdue * 100)}% vencido`} aria-label={row.name}><span>{row.name}</span></Link>)}
        </div>
        <div className="risk-axes"><span>Menos vendas</span><span>Mais vendas →</span></div>
      </section>;
    })()}
    {rows.length > 0 && <section className="panel"><div className="overflow-x-auto px-3 pb-3"><table className="data-table min-w-[920px]">
      <thead><tr><th>Loja</th>{sortTh("vendas", `Vendas (${days}d)`)}<th>Tendência</th>{sortTh("aprovacao", "Aprovação")}{sortTh("aberto", "Em aberto")}{sortTh("inadimplencia", "Inadimplência")}<th>Meta do mês</th></tr></thead>
      <tbody>{rows.map((row) => {
        const diff = Number(row.sales_cents_now) - Number(row.sales_cents_before);
        const goal = goals.get(row.store_id);
        const peer = segmentOf.get(row.segment ?? "");
        return <tr key={row.store_id} className={row.worse ? "is-priority" : ""}>
          <td><Link className="row-title" href={`/operador/lojas/${row.store_id}`}>{row.name}</Link><small>{segmentLabel(row.segment)}</small>
            <small className="md:!hidden">Vendas {formatCents(Number(row.sales_cents_now))} · inadimplência <strong className={row.overdue >= 0.1 ? "text-[var(--bad)]" : ""}>{String(Math.round(row.overdue * 1000) / 10).replace(".", ",")}%</strong></small></td>
          <td>{formatCents(Number(row.sales_cents_now))}<small>{row.sales_now} venda(s)</small></td>
          <td>{diff === 0 ? <small>estável</small> : <span className={diff > 0 ? "text-[var(--good)]" : "text-[var(--bad)]"}>{diff > 0 ? <TrendingUp size={13} className="inline" /> : <TrendingDown size={13} className="inline" />} {formatCents(Math.abs(diff))}</span>}</td>
          <td>{row.approval === null ? "—" : `${Math.round(row.approval * 100)}%`}<small>{row.approved} aprov. · {row.rejected} recus.</small></td>
          <td>{formatCents(Number(row.open_cents))}</td>
          <td><strong className={row.overdue >= 0.1 ? "text-[var(--bad)]" : ""}>{String(Math.round(row.overdue * 1000) / 10).replace(".", ",")}%</strong><small>{row.before === null ? "sem histórico" : `antes ${String(Math.round(row.before * 1000) / 10).replace(".", ",")}%`}{peer && peer.stores > 1 ? ` · segmento ${ratio(peer.overdue, peer.open)}` : ""}</small></td>
          <td>{goal ? <>{Math.round(Number(goal.sold_cents) / Number(goal.target_cents) * 100)}%<small>{formatCents(Number(goal.sold_cents))} de {formatCents(Number(goal.target_cents))}</small></> : <small>sem meta</small>}</td>
        </tr>;
      })}</tbody>
    </table></div></section>}
    {segments.length > 0 && <section className="panel mt-3">
      <div className="panel-header"><div><h2>Comparativo por segmento</h2><p>Lojas do mesmo segmento somadas ({days} dias) · a inadimplência de cada loja mostra a do segmento quando há mais de uma loja</p></div></div>
      <div className="overflow-x-auto px-3 pb-3"><table className="data-table min-w-[720px]">
        <thead><tr><th>Segmento</th><th>Lojas</th><th>Vendas ({days}d)</th><th>Venda média por loja</th><th>Aprovação</th><th>Inadimplência</th></tr></thead>
        <tbody>{segments.map((entry) => <tr key={entry.key}>
          <td className="font-semibold">{segmentLabel(entry.key || null)}</td><td>{entry.stores}</td>
          <td>{formatCents(entry.sales)}</td><td>{formatCents(Math.round(entry.sales / entry.stores))}</td>
          <td>{ratio(entry.approved, entry.approved + entry.rejected)}</td><td>{ratio(entry.overdue, entry.open)}</td>
        </tr>)}</tbody>
      </table></div>
    </section>}
  </div>;
}
