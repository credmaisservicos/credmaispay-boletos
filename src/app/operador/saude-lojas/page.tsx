import Link from "next/link";
import { ArrowRight, Search, TrendingDown, TrendingUp } from "lucide-react";
import { ErrorNote, PeriodFilter } from "@/components/ui";
import { CsvButton } from "@/components/operator/csv-button";
import { requireOperator } from "@/lib/operator/context";
import { STORE_SEGMENTS } from "@/lib/store/registration";
import { formatCents } from "@/lib/ui/labels";
import "./saude-lojas.css";

type Row = { store_id: string; name: string; segment: string | null; sales_now: number; sales_cents_now: number; sales_before: number; sales_cents_before: number; approved: number; rejected: number; open_cents: number; overdue_cents: number; overdue_before_ratio: number | null };

const pctText = (value: number) => `${String(Math.round(value * 1000) / 10).replace(".", ",")}%`;
const csvMoney = (cents: number) => (cents / 100).toFixed(2).replace(".", ",");
const normalized = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-BR");

/** Every store at a glance: the ones that need attention first, then the risk map and the full list. */
export default async function StoresHealthPage({ searchParams }: { searchParams: Promise<{ periodo?: string; ordem?: string; direcao?: string; q?: string; segmento?: string }> }) {
  const { client } = await requireOperator();
  const { periodo: daysParam, ordem, direcao, q, segmento } = await searchParams;
  const days = ["30", "90"].includes(daysParam ?? "") ? Number(daysParam) : 30;
  const search = typeof q === "string" ? q.trim().slice(0, 100) : "";
  const [{ data, error }, { data: goalRows }] = await Promise.all([client.rpc("stores_health", { p_days: days }), client.rpc("operator_store_goals", { p_month: null })]);
  const goals = new Map(((goalRows ?? []) as { store_id: string; target_cents: number; sold_cents: number }[]).map((row) => [row.store_id, row]));
  const all = ((data ?? []) as Row[]).map((row) => {
    const overdue = Number(row.open_cents) ? Number(row.overdue_cents) / Number(row.open_cents) : 0;
    const before = row.overdue_before_ratio === null ? null : Number(row.overdue_before_ratio);
    const decided = Number(row.approved) + Number(row.rejected);
    return { ...row, overdue, before, approval: decided ? Number(row.approved) / decided : null, worse: overdue >= 0.1 || (before !== null && overdue - before >= 0.05) };
  });
  // Same-segment comparison: totals per segment, so each store can be read against its peers.
  const segments = [...all.reduce((map, row) => {
    const key = row.segment ?? "";
    const entry = map.get(key) ?? { key, stores: 0, sales: 0, approved: 0, rejected: 0, open: 0, overdue: 0 };
    entry.stores += 1; entry.sales += Number(row.sales_cents_now); entry.approved += Number(row.approved); entry.rejected += Number(row.rejected);
    entry.open += Number(row.open_cents); entry.overdue += Number(row.overdue_cents);
    return map.set(key, entry);
  }, new Map<string, { key: string; stores: number; sales: number; approved: number; rejected: number; open: number; overdue: number }>()).values()].sort((a, b) => b.sales - a.sales);
  const segmentOf = new Map(segments.map((entry) => [entry.key, entry]));
  const segmentLabel = (key: string | null) => key ? STORE_SEGMENTS[key] ?? key : "Sem segmento";
  const ratio = (part: number, total: number) => total ? pctText(part / total) : "—";
  const segmentFilter = segmento !== undefined && segments.some((entry) => entry.key === segmento) ? segmento : "";
  const rows = all.filter((row) => (!segmentFilter || (row.segment ?? "") === segmentFilter) && normalized(row.name).includes(normalized(search)));

  // Without a valid column the database order stays.
  const SORTS: Record<string, (row: (typeof rows)[number]) => number> = { vendas: (row) => Number(row.sales_cents_now), aprovacao: (row) => row.approval ?? -1, aberto: (row) => Number(row.open_cents), inadimplencia: (row) => row.overdue };
  const order = typeof ordem === "string" && Object.hasOwn(SORTS, ordem) ? ordem : "";
  const direction = direcao === "asc" ? "asc" : "desc";
  if (order) rows.sort((a, b) => (direction === "asc" ? 1 : -1) * (SORTS[order](a) - SORTS[order](b)));
  const keep = { ...(search ? { q: search } : {}), ...(segmentFilter ? { segmento: segmentFilter } : {}) };
  const sortTh = (key: string, label: string) => <th aria-sort={order === key ? direction === "asc" ? "ascending" : "descending" : undefined}><Link className="table-link" href={`/operador/saude-lojas?${new URLSearchParams({ ...keep, periodo: String(days), ordem: key, direcao: order === key && direction === "desc" ? "asc" : "desc" })}`}>{label}{order === key ? direction === "asc" ? " ↑" : " ↓" : ""}</Link></th>;
  const alerts = rows.filter((row) => row.worse).sort((a, b) => b.overdue - a.overdue);

  return <div className="page-content ob-page sh-page">
    <header className="ob-hello">
      <div><p>Vendas, aprovação e inadimplência de cada loja, comparando com o período anterior.</p><h1>Saúde das lojas</h1></div>
      <div className="ob-acts">
        <CsvButton filename={`saude-das-lojas-${days}d.csv`} label="Exportar CSV" rows={[["Loja", "Segmento", `Vendas ${days}d (R$)`, "Vendas (qtd)", "Vendas período anterior (R$)", "Aprovadas", "Recusadas", "Em aberto (R$)", "Vencido (R$)", "Inadimplência (%)"], ...rows.map((row) => [row.name, segmentLabel(row.segment), csvMoney(Number(row.sales_cents_now)), String(row.sales_now), csvMoney(Number(row.sales_cents_before)), String(row.approved), String(row.rejected), csvMoney(Number(row.open_cents)), csvMoney(Number(row.overdue_cents)), String(Math.round(row.overdue * 1000) / 10).replace(".", ",")])]} />
      </div>
    </header>
    <div className="sh-bar">
      <PeriodFilter path="/operador/saude-lojas" params={{ ...keep, ...(order ? { ordem: order, direcao: direction } : {}) }} active={String(days)} options={[{ key: "30", label: "30 dias" }, { key: "90", label: "90 dias" }]} />
      <form method="get" className="ob-search" role="search">
        <Search size={16} aria-hidden="true" />
        <input type="hidden" name="periodo" value={days} />
        <label className="screen-reader-only" htmlFor="sh-q">Buscar loja</label><input id="sh-q" name="q" type="search" defaultValue={search} maxLength={100} placeholder="Buscar loja" />
        <label className="screen-reader-only" htmlFor="sh-seg">Segmento</label><select id="sh-seg" name="segmento" defaultValue={segmentFilter}><option value="">Todos os segmentos</option>{segments.map((entry) => <option key={entry.key} value={entry.key}>{segmentLabel(entry.key || null)}</option>)}</select>
        <button className="ob-chip is-on" type="submit">Filtrar</button>
      </form>
    </div>
    {error && <ErrorNote retry>Não foi possível calcular a saúde das lojas.</ErrorNote>}

    <section className="ob-card sh-alert om-rise" aria-labelledby="sh-alert-title">
      <div className="ob-head"><div><h2 id="sh-alert-title">Precisam de atenção</h2><p>Inadimplência a partir de 10% ou 5 pontos acima do período anterior. A conversa com a loja é sua; nada é bloqueado.</p></div><span className="ob-chip">{alerts.length}</span></div>
      {alerts.length === 0 ? <div className="ob-ghost">{rows.length === 0 ? "Nenhuma loja neste filtro." : "Nenhuma loja em alerta neste período."}</div>
        : <ul className="sh-cards om-stagger">{alerts.map((row) => <li key={row.store_id}><Link className="sh-store" href={`/operador/lojas/${row.store_id}`}>
          <strong>{row.name}</strong><small>{segmentLabel(row.segment)}</small>
          <span className="sh-big">{pctText(row.overdue)}</span>
          <small>{row.before === null ? "sem histórico anterior" : `antes ${pctText(row.before)}`} · {formatCents(Number(row.overdue_cents))} vencidos</small>
          <span className="sh-open">Abrir loja <ArrowRight size={14} aria-hidden="true" /></span></Link></li>)}</ul>}
    </section>

    {rows.length > 0 && (() => {
      const maxSales = Math.max(1, ...rows.map((row) => Number(row.sales_cents_now)));
      const maxLate = Math.max(.2, ...rows.map((row) => row.overdue));
      const seen = new Map<string, number>();
      const spot = (row: (typeof rows)[number]) => { const left = 8 + Number(row.sales_cents_now) / maxSales * 84, bottom = 16 + Math.min(1, row.overdue / maxLate) * 70; const key = `${Math.round(left / 4)}:${Math.round(bottom / 4)}`; const index = seen.get(key) ?? 0; seen.set(key, index + 1); return { left, bottom: bottom + index * 9 }; };
      return <section className="ob-card risk-matrix" aria-labelledby="risk-title"><div className="ob-head"><div><h2 id="risk-title">Matriz de risco</h2><p>Cada ponto é uma loja: mais à direita vende mais, mais acima atrasa mais ({days} dias).</p></div></div>
        <div className="risk-plot" role="img" aria-label={rows.map((row) => `${row.name}: vendas ${formatCents(Number(row.sales_cents_now))}, inadimplência ${Math.round(row.overdue * 100)}%`).join("; ")}>
          <span className="risk-q is-tl">Atenção<small>pouca venda, muito atraso</small></span><span className="risk-q is-tr">Crescer com cuidado<small>vende bem, atraso alto</small></span><span className="risk-q is-bl">Desenvolver<small>pouca venda, em dia</small></span><span className="risk-q is-br">Estrelas<small>vende bem, em dia</small></span>
          {rows.map((row) => <Link key={row.store_id} href={`/operador/lojas/${row.store_id}`} className={`risk-dot${row.overdue >= .1 ? " is-bad" : ""}`} style={(({ left, bottom }) => ({ left: `${left}%`, bottom: `${bottom}%` }))(spot(row))} data-tip={`${row.name}\n${formatCents(Number(row.sales_cents_now))} · ${Math.round(row.overdue * 100)}% vencido`} aria-label={row.name}><span>{row.name}</span></Link>)}
        </div>
        <div className="risk-axes"><span>Menos vendas</span><span>Mais vendas →</span></div>
      </section>;
    })()}

    <section className="ob-card" aria-labelledby="sh-all-title">
      <div className="ob-head"><div><h2 id="sh-all-title">Todas as lojas</h2><p>{rows.length} loja(s) · {days} dias</p></div></div>
      {rows.length === 0 ? <div className="ob-ghost">{error ? "As lojas aparecem aqui quando os dados carregarem." : search || segmentFilter ? "Nenhuma loja corresponde ao filtro." : "Nenhuma loja ativa para comparar ainda. Cadastre uma loja para acompanhar a saúde dela."}</div>
        : <div className="overflow-x-auto"><table className="data-table min-w-[920px]">
          <thead><tr><th>Loja</th>{sortTh("vendas", `Vendas (${days}d)`)}<th>Tendência</th>{sortTh("aprovacao", "Aprovação")}{sortTh("aberto", "Em aberto")}{sortTh("inadimplencia", "Inadimplência")}<th>Meta do mês</th></tr></thead>
          <tbody>{rows.map((row) => {
            const diff = Number(row.sales_cents_now) - Number(row.sales_cents_before);
            const goal = goals.get(row.store_id);
            const peer = segmentOf.get(row.segment ?? "");
            return <tr key={row.store_id} className={row.worse ? "is-priority" : ""}>
              <td><Link className="row-title" href={`/operador/lojas/${row.store_id}`}>{row.name}</Link><small>{segmentLabel(row.segment)}</small></td>
              <td>{formatCents(Number(row.sales_cents_now))}<small>{row.sales_now} venda(s)</small></td>
              <td>{diff === 0 ? <small>estável</small> : <span className={diff > 0 ? "text-[var(--good)]" : "text-[var(--bad)]"}>{diff > 0 ? <TrendingUp size={13} className="inline" /> : <TrendingDown size={13} className="inline" />} {formatCents(Math.abs(diff))}</span>}</td>
              <td>{row.approval === null ? "—" : `${Math.round(row.approval * 100)}%`}<small>{row.approved} aprov. · {row.rejected} recus.</small></td>
              <td>{formatCents(Number(row.open_cents))}</td>
              <td><strong className={row.overdue >= 0.1 ? "text-[var(--bad)]" : ""}>{pctText(row.overdue)}</strong><small>{row.before === null ? "sem histórico" : `antes ${pctText(row.before)}`}{peer && peer.stores > 1 ? ` · segmento ${ratio(peer.overdue, peer.open)}` : ""}</small></td>
              <td>{goal && Number(goal.target_cents) > 0 ? <><span className="sh-goal"><i style={{ width: `${Math.min(100, Math.round(Number(goal.sold_cents) / Number(goal.target_cents) * 100))}%` }} /></span>{Math.round(Number(goal.sold_cents) / Number(goal.target_cents) * 100)}%<small>{formatCents(Number(goal.sold_cents))} de {formatCents(Number(goal.target_cents))}</small></> : <small>sem meta</small>}</td>
            </tr>;
          })}</tbody>
        </table></div>}
    </section>

    {segments.length > 0 && <section className="ob-card">
      <div className="ob-head"><div><h2>Comparativo por segmento</h2><p>Lojas do mesmo segmento somadas ({days} dias)</p></div></div>
      <div className="overflow-x-auto"><table className="data-table min-w-[720px]">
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
