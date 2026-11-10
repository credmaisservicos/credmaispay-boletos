import Link from "next/link";
import { AlertTriangle } from "lucide-react";
import { ErrorNote, FilterChips } from "@/components/ui";
import { requireOperator } from "@/lib/operator/context";
import { STORE_SEGMENTS } from "@/lib/store/registration";
import { formatCents, formatDateTime, formatDay } from "@/lib/ui/labels";

type Insights = {
  days: number;
  funnel: { forms: number; submitted: number; approved: number; sales: number; paid_off: number };
  by_store: { store_id: string; store: string; submitted: number; approved: number; rejected: number; forms: number }[];
  by_hour: Record<string, number>; by_weekday: Record<string, number>;
  by_city: { city: string; sales: number; cents: number }[];
  by_segment: { segment: string; sales: number; avg_cents: number }[];
  agreements: { count: number; discount_cents: number; total_cents: number };
  cancellations: { sales: number; requests: number; returns: number };
  inactive_stores: { id: string; name: string; last: string | null }[];
  refusal_alerts: { id: string; name: string; rejected: number; decided: number }[];
  contacts_to_fix: number;
  first_unpaid: { application_id: string; name: string; store: string; due_on: string; cents: number }[];
};
/** First day of the current month (Brasília) as an ISO instant. */
const monthStart = () => { const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date()); return new Date(`${today.slice(0, 8)}01T00:00:00-03:00`).toISOString(); };
const monthProgress = () => { const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date()); const [year, month, day] = today.split("-").map(Number); return { day, daysInMonth: new Date(Date.UTC(year, month, 0)).getUTCDate() }; };
const WEEKDAYS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const CHANNELS: Record<string, string> = { phone: "ligação", whatsapp: "WhatsApp", email: "e-mail", sms: "SMS", in_person: "presencial", other: "outro" };

/** Operation indicators: funnel, stores, busy hours, cities, segments, agreements and alerts. */
export default async function OperatorInsightsPage({ searchParams }: { searchParams: Promise<{ dias?: string; ordem?: string; direcao?: string }> }) {
  const { client } = await requireOperator();
  const { dias: requested, ordem, direcao } = await searchParams;
  const days = ["7", "30", "90"].includes(requested ?? "") ? Number(requested) : 30;
  const [{ data, error }, { data: statsData, error: statsError }, { data: recovery, error: recoveryError }, { data: concentration, error: concentrationError }] = await Promise.all([client.rpc("operator_insights", { p_days: days }), client.rpc("analyst_stats"), client.rpc("collection_recovery", { p_days: days }), client.rpc("risk_concentration")]);
  const rec = recovery as { contacted_sales: number; recovered_sales: number; recovered_cents: number; by_channel: Record<string, number> } | null;
  const risk = (concentration ?? []) as { store_id: string; name: string; open_cents: number; share: number }[];
  const { data: goalRow, error: goalError } = await client.from("platform_settings").select("operation_goal_cents").eq("singleton", true).maybeSingle();
  // Summed in the database: one API request returns at most 1000 rows.
  const { data: monthSales, error: monthError } = await client.rpc("sales_since_summary", { p_since: monthStart(), p_store_id: null }).maybeSingle<{ sale_count: number; amount_cents: number }>();
  const monthCents = Number(monthSales?.amount_cents ?? 0);
  const { day, daysInMonth } = monthProgress();
  const projected = Math.round(monthCents / Math.max(1, day) * daysInMonth);
  const goal = goalRow?.operation_goal_cents ? Number(goalRow.operation_goal_cents) : null;
  const reasons = ((statsData as { refusal_reasons?: { reason: string; count: number }[] } | null)?.refusal_reasons ?? []);
  const insights = data as Insights | null;
  const funnel = insights?.funnel;
  const steps = funnel ? [["Fichas online", funnel.forms], ["Solicitações enviadas", funnel.submitted], ["Aprovadas", funnel.approved], ["Vendas", funnel.sales], ["Quitadas", funnel.paid_off]] as const : [];
  const maxStep = Math.max(1, ...steps.map(([, value]) => Number(value)));
  const hours = insights ? Object.entries(insights.by_hour).map(([hour, count]) => [Number(hour), Number(count)] as const).sort((a, b) => a[0] - b[0]) : [];
  // Without a valid column the database order stays.
  type StoreStat = Insights["by_store"][number];
  const SORTS: Record<string, (row: StoreStat) => number> = { fichas: (row) => Number(row.forms), enviadas: (row) => Number(row.submitted), aprovacao: (row) => Number(row.approved) + Number(row.rejected) ? Number(row.approved) / (Number(row.approved) + Number(row.rejected)) : -1 };
  const order = typeof ordem === "string" && Object.hasOwn(SORTS, ordem) ? ordem : "";
  const direction = direcao === "asc" ? "asc" : "desc";
  const byStore = order && insights ? [...insights.by_store].sort((a, b) => (direction === "asc" ? 1 : -1) * (SORTS[order](a) - SORTS[order](b))) : insights?.by_store ?? [];
  const sortTh = (key: string, label: string) => <th aria-sort={order === key ? direction === "asc" ? "ascending" : "descending" : undefined}><Link className="table-link" href={`/operador/indicadores?${new URLSearchParams({ dias: String(days), ordem: key, direcao: order === key && direction === "desc" ? "asc" : "desc" })}`}>{label}{order === key ? direction === "asc" ? " ↑" : " ↓" : ""}</Link></th>;
  const maxHour = Math.max(1, ...hours.map(([, count]) => count));

  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Resultados</p><h1>Indicadores da operação</h1><p>Funil completo, desempenho por loja, horários, cidades, segmentos, acordos, cancelamentos e alertas.</p></div>
      <div className="inline-actions"><Link className="button-secondary tv-link" href="/operador/tv">Painel para TV</Link></div></div>
    <FilterChips active={String(days)} items={[7, 30, 90].map((n) => ({ key: String(n), label: `${n} dias`, href: `/operador/indicadores?${new URLSearchParams({ dias: String(n), ...(order ? { ordem: order, direcao: direction } : {}) })}` }))} />
    {[[statsError, "motivos de recusa"], [recoveryError, "recuperação da cobrança"], [concentrationError, "concentração de risco"], [goalError, "meta do mês"]].some(([failed]) => failed) && <ErrorNote retry>Não foi possível consultar: {[[statsError, "motivos de recusa"], [recoveryError, "recuperação da cobrança"], [concentrationError, "concentração de risco"], [goalError, "meta do mês"]].filter(([failed]) => failed).map(([, label]) => label).join(", ")}. Esses blocos aparecem vazios até os dados carregarem.</ErrorNote>}
    {monthError ? <ErrorNote retry>Não foi possível consultar as vendas do mês.</ErrorNote> : <section className="detail-card mb-3"><h2>Vendas do mês</h2><p>{formatCents(monthCents)} até hoje · projeção para o mês: <strong>{formatCents(projected)}</strong>{goal ? ` · meta ${formatCents(goal)} (${Math.round(monthCents / goal * 100)}% atingido, projeção ${Math.round(projected / goal * 100)}%)` : <> · <Link className="table-link action-control" href="/operador/fechamento">defina a meta no Fechamento do mês</Link></>}</p>{goal && <div className="progress-line mt-2"><span style={{ width: `${Math.min(100, Math.round(monthCents / goal * 100))}%` }} /></div>}</section>}
    {error || !insights ? <ErrorNote>Não foi possível calcular os indicadores.</ErrorNote> : <>
      <section className="panel"><div className="panel-header"><div><h2>Funil</h2><p>Da ficha online até a quitação, nos últimos {days} dias</p></div></div>
        <ol className="funnel">{steps.map(([label, value], index) => <li key={label}><span className="funnel-label">{label}</span><span className="funnel-bar"><span style={{ width: `${Math.max(3, Math.round(Number(value) / maxStep * 100))}%` }} /></span><strong>{Number(value)}</strong>{index > 0 && Number(steps[index - 1][1]) > 0 ? <small>{Math.round(Number(value) / Number(steps[index - 1][1]) * 100)}%</small> : <small />}</li>)}</ol>
      </section>

      {(insights.refusal_alerts.length > 0 || insights.inactive_stores.length > 0 || insights.contacts_to_fix > 0) && <section className="detail-card mt-3">
        <h2><AlertTriangle size={15} className="mr-1 inline" />Alertas</h2>
        <ul className="alert-list">
          {insights.refusal_alerts.map((row) => <li key={row.id}><Link className="table-link" href={`/operador/lojas/${row.id}`}>{row.name}</Link>: {Number(row.rejected)} de {Number(row.decided)} decisões foram recusas (mais da metade). Vale conversar sobre o perfil dos clientes enviados.</li>)}
          {insights.inactive_stores.map((row) => <li key={row.id}><Link className="table-link" href={`/operador/lojas/${row.id}`}>{row.name}</Link>: sem solicitações há mais de 30 dias{row.last ? ` (última em ${formatDateTime(row.last)})` : " (nunca enviou)"}.</li>)}
          {insights.contacts_to_fix > 0 && <li>{insights.contacts_to_fix} cliente(s) com telefone ou e-mail inválido: os lembretes podem não chegar. <Link className="table-link action-control" href="/operador/contatos-invalidos">Ver contatos inválidos</Link></li>}
        </ul>
      </section>}

      <div className="settings-columns mt-3">
        <section className="panel"><div className="panel-header"><div><h2>Por loja</h2><p>Fichas, solicitações e aprovação</p></div></div>
          <div className="overflow-x-auto px-3 pb-3"><table className="data-table"><thead><tr><th>Loja</th>{sortTh("fichas", "Fichas")}{sortTh("enviadas", "Enviadas")}{sortTh("aprovacao", "Aprovação")}</tr></thead><tbody>
            {byStore.map((row) => <tr key={row.store_id ?? row.store}><td>{row.store_id ? <Link className="row-title" href={`/operador/lojas/${row.store_id}`}>{row.store}</Link> : row.store}</td><td>{Number(row.forms)}</td><td>{Number(row.submitted)}</td><td>{Number(row.approved) + Number(row.rejected) ? `${Math.round(Number(row.approved) / (Number(row.approved) + Number(row.rejected)) * 100)}%` : "—"}</td></tr>)}
          </tbody></table></div></section>
        <section className="panel"><div className="panel-header"><div><h2>Horários e dias</h2><p>Quando as solicitações chegam</p></div></div>
          <div className="px-4 pb-4">{hours.length ? <div className="hour-bars is-large">{hours.map(([hour, count]) => <div key={hour} tabIndex={0} aria-label={`${hour}h: ${count} solicitações`} data-tip={`${hour}h: ${count} solicitações`}><span style={{ height: `${Math.round(count / maxHour * 100)}%` }} /><small>{hour}h</small></div>)}</div> : <p className="empty-state">Sem dados.</p>}
            <p className="text-[12px] text-muted mt-2">{Object.entries(insights.by_weekday).sort((a, b) => Number(b[1]) - Number(a[1])).map(([day, count]) => `${WEEKDAYS[Number(day)]}: ${count}`).join(" · ")}</p></div></section>
        <section className="panel"><div className="panel-header"><div><h2>Cidades com mais vendas</h2></div></div>
          <ul className="ranking-list px-3 pb-3">{insights.by_city.map((row, index) => <li key={row.city}><span>{index + 1}</span><strong>{row.city}</strong><small>{Number(row.sales)} venda(s) · {formatCents(Number(row.cents))}</small></li>)}</ul></section>
        <section className="panel"><div className="panel-header"><div><h2>Ticket médio por segmento</h2></div></div>
          <ul className="ranking-list px-3 pb-3">{insights.by_segment.map((row, index) => <li key={row.segment}><span>{index + 1}</span><strong>{STORE_SEGMENTS[row.segment] ?? row.segment}</strong><small>{Number(row.sales)} venda(s) · média {formatCents(Number(row.avg_cents))}</small></li>)}</ul></section>
        {rec && <section className="detail-card"><h2>Recuperação pela cobrança</h2><p>{Number(rec.recovered_sales)} de {Number(rec.contacted_sales)} venda(s) contatadas pagaram em até 7 dias · {formatCents(Number(rec.recovered_cents))} recuperados{Object.keys(rec.by_channel).length ? ` · contatos: ${Object.entries(rec.by_channel).map(([channel, count]) => `${CHANNELS[channel] ?? channel} ${count}`).join(", ")}` : ""}</p></section>}
        {risk.length > 0 && <section className="panel"><div className="panel-header"><div><h2>Concentração de risco</h2><p>Parte do saldo em aberto em cada loja</p></div></div>
          <ul className="ranking-list px-3 pb-3">{risk.map((row, index) => <li key={row.store_id}><span>{index + 1}</span><strong>{row.name}</strong><small>{formatCents(Number(row.open_cents))} · {String(Math.round(Number(row.share) * 1000) / 10).replace(".", ",")}%{Number(row.share) > 0.4 ? " · concentração alta" : ""}</small></li>)}</ul></section>}
        <section className="panel"><div className="panel-header"><div><h2>Motivos de recusa mais comuns</h2><p>Últimos 90 dias</p></div></div>
          {reasons.length ? <ul className="ranking-list px-3 pb-3">{reasons.map((row, index) => <li key={row.reason}><span>{index + 1}</span><strong>{row.reason}</strong><small>{Number(row.count)}x</small></li>)}</ul> : <p className="empty-state">Nenhuma recusa no período.</p>}</section>
        <section className="detail-card"><h2>Acordos</h2><p>{Number(insights.agreements.count)} acordo(s) · {formatCents(Number(insights.agreements.total_cents))} renegociado · {formatCents(Number(insights.agreements.discount_cents))} em descontos</p></section>
        <section className="detail-card"><h2>Cancelamentos e devoluções</h2><p>{Number(insights.cancellations.sales)} venda(s) cancelada(s) · {Number(insights.cancellations.requests)} pedido(s) das lojas, {Number(insights.cancellations.returns)} de devolução</p></section>
      </div>

      <section className="panel mt-3"><div className="panel-header"><div><h2>Primeira parcela não paga</h2><p>Sinal precoce de inadimplência: contate logo</p></div><span className="count-pill">{insights.first_unpaid.length}</span></div>
        {insights.first_unpaid.length === 0 ? <p className="empty-state">Nenhum cliente com a primeira parcela em atraso.</p> : <ul className="action-list">{insights.first_unpaid.map((row) => <li key={row.application_id} className="action-item"><div className="min-w-0"><Link className="row-title" href={`/operador/solicitacoes/${row.application_id}`}>{row.name}</Link><small>{row.store} · venceu {formatDay(row.due_on)} · {formatCents(Number(row.cents))}</small></div></li>)}</ul>}
      </section>
    </>}
  </div>;
}
