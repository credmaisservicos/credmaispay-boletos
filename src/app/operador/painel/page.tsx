import Link from "next/link";
import { Banknote, CheckCircle2, Clock3, Download, Scale, TrendingUp } from "lucide-react";
import { MonthBars } from "@/components/month-bars";
import { ErrorNote, FilterChips, Metric } from "@/components/ui";
import { requireOperator } from "@/lib/operator/context";
import { addDays, daysSince } from "@/lib/ui/dates";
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

export default async function OperatorDashboardPage({ searchParams }: { searchParams: Promise<{ periodo?: string; desde?: string }> }) {
  const { client } = await requireOperator();
  const params = await searchParams;
  const today = todayInBrazil();
  // A free start date ("Desde") replaces the fixed periods; the previous period then has the same length.
  const customDays = daysSince(params.desde, today);
  const period: { key: string; label: string; days: number } = customDays ? { key: "custom", label: `Desde ${formatDay(params.desde!)}`, days: customDays } : PERIODS.find((item) => item.key === params.periodo) ?? PERIODS[0];
  const since = addDays(today, -period.days);
  // All aggregation happens in the database function (responses are capped at max_rows).
  const previousSince = addDays(since, -period.days);
  const [{ data, error }, { data: wider }, { data: reviewTimes }, { data: team }, { data: series }, { data: reconciliation }] = await Promise.all([
    client.rpc("operator_dashboard", { p_since: since }),
    // Previous period = (since - days .. since): the wider window minus the current one.
    client.rpc("operator_dashboard", { p_since: previousSince }),
    // Analysis time per operator: first decision of each request minus its submission (computed in the database).
    client.rpc("operator_review_times", { p_since: since }),
    client.rpc("operator_team"),
    client.rpc("operator_monthly_series", { p_months: 12, p_store_id: null }),
    client.rpc("operator_reconciliation_summary"),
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
  const operatorEmail = new Map(((team ?? []) as { user_id: string; email: string }[]).map((row) => [row.user_id, row.email]));
  const operatorRows = ((reviewTimes ?? []) as { operator_id: string; decisions: number; avg_minutes: number | null }[]).map((row) => ({ id: row.operator_id, name: operatorEmail.get(row.operator_id) ?? "Operador", count: Number(row.decisions), avg: row.avg_minutes == null ? null : Number(row.avg_minutes) }));
  const months = ((series ?? []) as { month: string; applications: number; approved: number; rejected: number; sales: number; sold_cents: number }[]).map((row) => ({ key: row.month, label: new Intl.DateTimeFormat("pt-BR", { month: "short", timeZone: "UTC" }).format(new Date(`${row.month.slice(0, 10)}T12:00:00Z`)).replace(".", ""), approved: Number(row.approved), rejected: Number(row.rejected), sold: Number(row.sold_cents) }));
  const exceptions = ((reconciliation ?? []) as { item_count: number; amount_cents: number }[]).reduce((sum, row) => ({ count: sum.count + Number(row.item_count), amount: sum.amount + Number(row.amount_cents) }), { count: 0, amount: 0 });
  const bySales = [...rows].filter((row) => row.sold_cents > 0).sort((a, b) => b.sold_cents - a.sold_cents).slice(0, 5);
  const byOverdue = [...rows].filter((row) => row.open_cents > 0).sort((a, b) => b.overdue_cents / b.open_cents - a.overdue_cents / a.open_cents).slice(0, 5);
  const decided = total("approved") + total("rejected");
  const reviewed = rows.filter((row) => row.avg_review_minutes != null && row.applications > 0);
  const avgReview = reviewed.length
    ? reviewed.reduce((sum, row) => sum + Number(row.avg_review_minutes) * row.applications, 0) / reviewed.reduce((sum, row) => sum + row.applications, 0)
    : null;

  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Painel do operador</p><h1>Painel gerencial</h1><p>Propostas, vendas e recebimentos desde {formatDay(since)}. Saldos em aberto e repasses a enviar são atuais.</p></div></div>
    <div className="mb-1 flex flex-wrap items-center justify-between gap-2"><FilterChips active={period.key} items={PERIODS.map((item) => ({ key: item.key, label: item.label, href: `/operador/painel?periodo=${item.key}` }))} /><form method="get" className="period-custom"><label htmlFor="period-since">Desde</label><input id="period-since" type="date" name="desde" min={addDays(today, -730)} max={addDays(today, -1)} defaultValue={customDays ? params.desde : ""} /><button className="button-secondary" type="submit">Aplicar</button></form><a className="button-secondary" href={period.key === "custom" ? `/operador/painel/exportar?desde=${params.desde}` : `/operador/painel/exportar?periodo=${period.key}`}><Download size={14} /> Exportar CSV</a></div>
    {error && <ErrorNote retry>Não foi possível carregar o painel. Atualize a página.</ErrorNote>}

    <section className="metric-grid mt-3" aria-label="Indicadores do período">
      <Metric label="Taxa de aprovação" value={percent(total("approved"), decided)} note={`${total("approved")} aprovadas · ${total("rejected")} recusadas · ${total("applications")} recebidas (${delta("applications")})`} icon={<CheckCircle2 size={16} />} accent />
      <Metric label="Tempo médio de análise" value={minutes(avgReview)} note="do envio à primeira decisão" icon={<Clock3 size={16} />} />
      <Metric label="Vendido" value={formatCents(total("sold_cents"))} note={`${total("sales")} venda(s) · ${delta("sold_cents", true)}`} icon={<TrendingUp size={16} />} />
      <Metric label="Recebido pela CredMaisPay" value={formatCents(total("received_cents"))} note={`${delta("received_cents", true)} · retido (acréscimo + comissão): ${formatCents(total("credmais_share_cents"))}`} icon={<Banknote size={16} />} />
    </section>
    <section className="metric-grid is-five" aria-label="Saldos atuais">
      <Metric label="Em aberto (parcelas)" value={formatCents(total("open_cents"))} note="todas as lojas" icon={<Clock3 size={16} />} href="/operador/cobrancas" />
      <Metric label="Vencido" value={formatCents(total("overdue_cents"))} note={`${percent(total("overdue_cents"), total("open_cents"))} do saldo em aberto`} icon={<Clock3 size={16} />} href="/operador/vencidas" />
      <Metric label="Repasses a enviar" value={formatCents(total("payout_pending_cents"))} note="pendentes, em processamento ou com falha" icon={<Banknote size={16} />} href="/operador/repasses" />
      <Metric label="Repassado no período" value={formatCents(total("payout_completed_cents"))} note={`concluídos · ${delta("payout_completed_cents", true)}`} icon={<CheckCircle2 size={16} />} href="/operador/repasses?filtro=concluidos" />
      <Metric label="Exceções de dinheiro" value={exceptions.count} note={exceptions.count ? `${formatCents(exceptions.amount)} a conferir na conciliação` : "nada a conferir"} icon={<Scale size={16} />} accent={exceptions.count > 0} href="/operador/conciliacao" />
    </section>

    <div className="settings-columns mb-3">
      <section className="panel p-4"><MonthBars title="Vendido por mês" caption="Vendas não canceladas, últimos 12 meses" points={months.map((row) => ({ key: row.key, label: row.label, value: row.sold, display: formatCents(row.sold) }))} /></section>
      <section className="panel p-4"><MonthBars title="Taxa de aprovação por mês" caption="Aprovadas ÷ (aprovadas + recusadas), pelo mês de envio" points={months.map((row) => { const rate = row.approved + row.rejected ? Math.round(row.approved / (row.approved + row.rejected) * 1000) / 10 : 0; return { key: row.key, label: row.label, value: rate, display: row.approved + row.rejected ? `${String(rate).replace(".", ",")}% (${row.approved}/${row.approved + row.rejected})` : "sem decisões" }; })} /></section>
    </div>

    <div className="settings-columns mb-3">
      <section className="panel">
        <div className="panel-header"><div><h2>Análise por operador</h2><p>Primeira decisão de cada solicitação no período</p></div><span className="count-pill">{operatorRows.length}</span></div>
        {operatorRows.length === 0 ? <p className="empty-state">Nenhuma decisão no período.</p> : <ul className="action-list">{operatorRows.map((row) => <li key={row.id} className="action-item"><div className="min-w-0"><strong>{row.name}</strong><small>{row.count} decisão(ões)</small></div><strong className="shrink-0">{minutes(row.avg)}</strong></li>)}</ul>}
      </section>
      <section className="panel">
        <div className="panel-header"><div><h2>Ranking de lojas</h2><p>Mais vendas no período e maior atraso na carteira atual</p></div></div>
        <div className="grid gap-2 px-3 pb-3 sm:grid-cols-2">
          <div className="ranking-block"><h3 className="ranking-title">Mais vendem no período</h3>
          <ol className="ranking-list">{bySales.map((row, index) => <li key={row.store_id}><span>{index + 1}</span><Link href={`/operador/lojas/${row.store_id}`}>{row.store_name}</Link><strong>{formatCents(row.sold_cents)}</strong></li>)}{bySales.length === 0 && <li className="text-muted">Sem vendas.</li>}</ol>
          </div><div className="ranking-block"><h3 className="ranking-title">Maior atraso na carteira</h3><ol className="ranking-list is-bad">{byOverdue.map((row, index) => <li key={row.store_id}><span>{index + 1}</span><Link href={`/operador/lojas/${row.store_id}`}>{row.store_name}</Link><strong>{percent(row.overdue_cents, row.open_cents)}</strong></li>)}{byOverdue.length === 0 && <li className="text-muted">Sem carteira.</li>}</ol></div>
        </div>
      </section>
    </div>

    <section className="panel">
      <div className="panel-header"><div><h2>Por loja</h2><p>{period.label}</p></div><span className="count-pill">{rows.length}</span></div>
      {!error && rows.length === 0 && <p className="empty-state">Nenhuma loja cadastrada.</p>}
      {rows.length > 0 && <div className="overflow-x-auto px-3 pb-3"><table className="data-table money-table min-w-[1100px]">
        <thead><tr><th>Loja</th><th>Propostas</th><th>Aprovação</th><th>Análise média</th><th>Vendas</th><th className="is-money">Vendido</th><th className="is-money">Recebido</th><th className="is-money">Em aberto</th><th className="is-money">Vencido</th><th className="is-money">A repassar</th></tr></thead>
        <tbody>{rows.map((row) => <tr key={row.store_id}>
          <td><Link href={`/operador/lojas/${row.store_id}`} className="row-title">{row.store_name}</Link>{!row.store_active && <small>Suspensa</small>}
            <small className="md:!hidden">Vendido <strong>{formatCents(row.sold_cents)}</strong> · vencido {formatCents(row.overdue_cents)} · aprovação {percent(row.approved, row.approved + row.rejected)}</small></td>
          <td>{row.applications}<small>{row.cancelled ? `${row.cancelled} cancelada(s)` : ""}</small></td>
          <td>{percent(row.approved, row.approved + row.rejected)}<small>{row.approved} / {row.approved + row.rejected}</small></td>
          <td>{minutes(row.avg_review_minutes)}</td>
          <td>{row.sales}</td>
          <td className="is-money font-bold">{formatCents(row.sold_cents)}</td>
          <td className="is-money">{formatCents(row.received_cents)}<small>retido {formatCents(row.credmais_share_cents)}</small></td>
          <td className="is-money">{formatCents(row.open_cents)}</td>
          <td className={`is-money ${row.overdue_cents ? "font-semibold text-[var(--bad)]" : ""}`}>{formatCents(row.overdue_cents)}<small>{percent(row.overdue_cents, row.open_cents)}</small></td>
          <td className="is-money">{formatCents(row.payout_pending_cents)}</td>
        </tr>)}</tbody>
        <tfoot><tr className="total-row"><td>Total</td><td>{total("applications")}</td><td>{percent(total("approved"), decided)}<small>{total("approved")} / {decided}</small></td><td>{minutes(avgReview)}</td><td>{total("sales")}</td><td className="is-money">{formatCents(total("sold_cents"))}</td><td className="is-money">{formatCents(total("received_cents"))}<small>retido {formatCents(total("credmais_share_cents"))}</small></td><td className="is-money">{formatCents(total("open_cents"))}</td><td className="is-money">{formatCents(total("overdue_cents"))}<small>{percent(total("overdue_cents"), total("open_cents"))}</small></td><td className="is-money">{formatCents(total("payout_pending_cents"))}</td></tr></tfoot>
      </table></div>}
    </section>
    <p className="page-footnote">Aprovação = aprovadas ÷ (aprovadas + recusadas) entre as propostas recebidas no período. Recebido inclui entradas e parcelas pagas no período; o valor retido é a parte que não vai para a loja (acréscimo das parcelas + comissão sobre o produto).</p>
  </div>;
}
