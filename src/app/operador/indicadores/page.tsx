import Link from "next/link";
import { OperatorRelatedNav } from "@/components/operator/related-nav";
import { ErrorNote, PeriodFilter } from "@/components/ui";
import { CountUp } from "@/components/operator/count-up";
import { CsvButton } from "@/components/operator/csv-button";
import { requireOperator } from "@/lib/operator/context";
import { STORE_SEGMENTS } from "@/lib/store/registration";
import { formatCents, formatDateTime, formatDay } from "@/lib/ui/labels";
import "./indicadores.css";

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
export default async function OperatorInsightsPage({ searchParams }: { searchParams: Promise<{ periodo?: string; ordem?: string; direcao?: string }> }) {
  const { client } = await requireOperator();
  const { periodo: requested, ordem, direcao } = await searchParams;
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
  const sortTh = (key: string, label: string) => <th aria-sort={order === key ? direction === "asc" ? "ascending" : "descending" : undefined}><Link className="table-link" href={`/operador/indicadores?${new URLSearchParams({ periodo: String(days), ordem: key, direcao: order === key && direction === "desc" ? "asc" : "desc" })}`}>{label}{order === key ? direction === "asc" ? " ↑" : " ↓" : ""}</Link></th>;
  const maxHour = Math.max(1, ...hours.map(([, count]) => count));

  const monthPct = goal ? Math.round(monthCents / goal * 100) : 0;
  const projectedPct = goal ? Math.round(projected / goal * 100) : 0;
  const recoveredPct = rec && Number(rec.contacted_sales) ? Math.round(Number(rec.recovered_sales) / Number(rec.contacted_sales) * 100) : 0;
  const approvalPct = funnel && Number(funnel.submitted) ? Math.round(Number(funnel.approved) / Number(funnel.submitted) * 100) : 0;
  const salesPct = funnel && Number(funnel.approved) ? Math.round(Number(funnel.sales) / Number(funnel.approved) * 100) : 0;
  const failedBlocks = [[statsError, "motivos de recusa"], [recoveryError, "recuperação da cobrança"], [concentrationError, "concentração de risco"], [goalError, "meta do mês"]].filter(([failed]) => failed).map(([, label]) => label);
  const meter = (value: number, label: string) => <div className="in-meter" role="img" aria-label={`${label}: ${value}%`}><i className="om-grow" style={{ width: `${Math.min(100, Math.max(0, value))}%` }} /></div>;

  return <div className="page-content ob-page in-page">
    <header className="ob-hello">
      <div><p>Funil completo, desempenho por loja, horários, cidades, segmentos, acordos, cancelamentos e alertas.</p><h1>Indicadores da operação</h1></div>
      <div className="ob-acts">
        <CsvButton filename={`indicadores-por-loja-${days}d.csv`} label="Exportar lojas (CSV)" rows={[["Loja", "Fichas", "Enviadas", "Aprovadas", "Recusadas"], ...byStore.map((row) => [row.store, String(row.forms), String(row.submitted), String(row.approved), String(row.rejected)])]} />
      </div>
    </header>
    <OperatorRelatedNav current="indicadores" />
    <PeriodFilter path="/operador/indicadores" params={order ? { ordem: order, direcao: direction } : {}} active={String(days)} options={[7, 30, 90].map((n) => ({ key: String(n), label: `${n} dias` }))} />
    {failedBlocks.length > 0 && <ErrorNote retry>Não foi possível consultar: {failedBlocks.join(", ")}. Esses blocos aparecem vazios até os dados carregarem.</ErrorNote>}

    <div className="in-goals om-stagger">
      <section className="ob-card in-goal is-lead" aria-labelledby="in-month"><h2 id="in-month">Vendas do mês</h2>
        {monthError ? <ErrorNote retry>Não foi possível consultar as vendas do mês.</ErrorNote> : <>
          <span className="ob-big"><CountUp value={monthCents} format="brl" /></span>
          {goal ? <>{meter(monthPct, "Meta do mês atingida")}<p className="ob-quiet">{monthPct}% da meta de {formatCents(goal)} · projeção {formatCents(projected)} ({projectedPct}%)</p></>
            : <><p className="ob-quiet">Projeção para o mês: {formatCents(projected)}.</p><Link className="ob-chip" href="/operador/fechamento">Definir a meta no Fechamento do mês</Link></>}</>}
      </section>
      <section className="ob-card in-goal" aria-labelledby="in-approval"><h2 id="in-approval">Aprovação</h2>
        <span className="ob-big">{funnel ? `${approvalPct}%` : "—"}</span>{meter(approvalPct, "Aprovadas sobre enviadas")}<p className="ob-quiet">{funnel ? `${Number(funnel.approved)} aprovadas de ${Number(funnel.submitted)} enviadas` : "Sem dados no período."}</p>
      </section>
      <section className="ob-card in-goal" aria-labelledby="in-sales"><h2 id="in-sales">Aprovadas que viraram venda</h2>
        <span className="ob-big">{funnel ? `${salesPct}%` : "—"}</span>{meter(salesPct, "Vendas sobre aprovadas")}<p className="ob-quiet">{funnel ? `${Number(funnel.sales)} venda(s) de ${Number(funnel.approved)} aprovadas` : "Sem dados no período."}</p>
      </section>
      <section className="ob-card in-goal" aria-labelledby="in-recovery"><h2 id="in-recovery">Recuperação pela cobrança</h2>
        <span className="ob-big">{rec ? `${recoveredPct}%` : "—"}</span>{meter(recoveredPct, "Contatadas que pagaram em até 7 dias")}
        <p className="ob-quiet">{rec ? `${Number(rec.recovered_sales)} de ${Number(rec.contacted_sales)} contatadas pagaram em até 7 dias · ${formatCents(Number(rec.recovered_cents))}` : "Sem contatos de cobrança no período."}</p>
        {rec && Object.keys(rec.by_channel).length > 0 && <p className="ob-quiet">Contatos: {Object.entries(rec.by_channel).map(([channel, count]) => `${CHANNELS[channel] ?? channel} ${count}`).join(", ")}</p>}
      </section>
    </div>

    {error || !insights ? <ErrorNote retry>Não foi possível calcular os indicadores.</ErrorNote> : <>
      <div className="in-row">
        <section className="ob-card" aria-labelledby="in-funnel"><div className="ob-head"><div><h2 id="in-funnel">Funil</h2><p>Da ficha online até a quitação, nos últimos {days} dias</p></div></div>
          <ol className="funnel">{steps.map(([label, value], index) => <li key={label}><span className="funnel-label">{label}</span><span className="funnel-bar"><span className="om-grow" style={{ width: `${Math.max(3, Math.round(Number(value) / maxStep * 100))}%` }} /></span><strong>{Number(value)}</strong>{index > 0 && Number(steps[index - 1][1]) > 0 ? <small>{Math.round(Number(value) / Number(steps[index - 1][1]) * 100)}%</small> : <small />}</li>)}</ol>
        </section>
        <section className="ob-card" aria-labelledby="in-alerts"><div className="ob-head"><div><h2 id="in-alerts">Alertas</h2><p>Para conversar com a loja ou corrigir o cadastro</p></div></div>
          {(insights.refusal_alerts.length > 0 || insights.inactive_stores.length > 0 || insights.contacts_to_fix > 0) ? <ul className="alert-list">
            {insights.refusal_alerts.map((row) => <li key={row.id}><Link className="table-link" href={`/operador/lojas/${row.id}`}>{row.name}</Link>: {Number(row.rejected)} de {Number(row.decided)} decisões foram recusas (mais da metade). Vale conversar sobre o perfil dos clientes enviados.</li>)}
            {insights.inactive_stores.map((row) => <li key={row.id}><Link className="table-link" href={`/operador/lojas/${row.id}`}>{row.name}</Link>: sem solicitações há mais de 30 dias{row.last ? ` (última em ${formatDateTime(row.last)})` : " (nunca enviou)"}.</li>)}
            {insights.contacts_to_fix > 0 && <li>{insights.contacts_to_fix} cliente(s) com telefone ou e-mail inválido: os lembretes podem não chegar. <Link className="table-link action-control" href="/operador/contatos-invalidos">Ver contatos inválidos</Link></li>}
          </ul> : <div className="ob-ghost">Nenhum alerta agora. Lojas com muitas recusas ou paradas aparecem aqui.</div>}
        </section>
      </div>

      <div className="in-row is-even">
        <section className="ob-card" aria-labelledby="in-stores"><div className="ob-head"><div><h2 id="in-stores">Por loja</h2><p>Fichas, solicitações e aprovação</p></div></div>
          {byStore.length === 0 ? <div className="ob-ghost">Nenhuma ficha ou solicitação no período.</div> : <div className="overflow-x-auto"><table className="data-table"><thead><tr><th>Loja</th>{sortTh("fichas", "Fichas")}{sortTh("enviadas", "Enviadas")}{sortTh("aprovacao", "Aprovação")}</tr></thead><tbody>
            {byStore.map((row) => <tr key={row.store_id ?? row.store}><td>{row.store_id ? <Link className="row-title" href={`/operador/lojas/${row.store_id}`}>{row.store}</Link> : row.store}</td><td>{Number(row.forms)}</td><td>{Number(row.submitted)}</td><td>{Number(row.approved) + Number(row.rejected) ? `${Math.round(Number(row.approved) / (Number(row.approved) + Number(row.rejected)) * 100)}%` : "—"}</td></tr>)}
          </tbody></table></div>}</section>
        <section className="ob-card" aria-labelledby="in-hours"><div className="ob-head"><div><h2 id="in-hours">Horários e dias</h2><p>Quando as solicitações chegam</p></div></div>
          {hours.length ? <><div className="hour-bars is-large">{hours.map(([hour, count]) => <div key={hour} tabIndex={0} aria-label={`${hour}h: ${count} solicitações`} data-tip={`${hour}h: ${count} solicitações`}><span className="om-grow-y" style={{ height: `${Math.round(count / maxHour * 100)}%` }} /><small>{hour}h</small></div>)}</div>
            <p className="ob-quiet">{Object.entries(insights.by_weekday).sort((a, b) => Number(b[1]) - Number(a[1])).map(([day, count]) => `${WEEKDAYS[Number(day)]}: ${count}`).join(" · ")}</p></> : <div className="ob-ghost">Sem solicitações no período.</div>}</section>
      </div>

      <div className="in-row is-even is-three">
        <section className="ob-card" aria-labelledby="in-cities"><h2 id="in-cities">Cidades com mais vendas</h2>
          {insights.by_city.length ? <ul className="ranking-list">{insights.by_city.map((row, index) => <li key={row.city}><span>{index + 1}</span><strong>{row.city}</strong><small>{Number(row.sales)} venda(s) · {formatCents(Number(row.cents))}</small></li>)}</ul> : <div className="ob-ghost">Nenhuma venda no período.</div>}</section>
        <section className="ob-card" aria-labelledby="in-segments"><h2 id="in-segments">Ticket médio por segmento</h2>
          {insights.by_segment.length ? <ul className="ranking-list">{insights.by_segment.map((row, index) => <li key={row.segment}><span>{index + 1}</span><strong>{STORE_SEGMENTS[row.segment] ?? row.segment}</strong><small>{Number(row.sales)} venda(s) · média {formatCents(Number(row.avg_cents))}</small></li>)}</ul> : <div className="ob-ghost">Nenhuma venda no período.</div>}</section>
        <section className="ob-card" aria-labelledby="in-risk"><h2 id="in-risk">Concentração de risco</h2>
          {risk.length > 0 ? <ul className="ranking-list">{risk.map((row, index) => <li key={row.store_id}><span>{index + 1}</span><strong>{row.name}</strong><small>{formatCents(Number(row.open_cents))} · {String(Math.round(Number(row.share) * 1000) / 10).replace(".", ",")}%{Number(row.share) > 0.4 ? " · concentração alta" : ""}</small></li>)}</ul> : <div className="ob-ghost">Sem saldo em aberto nas lojas.</div>}</section>
      </div>

      <div className="in-row is-even is-three">
        <section className="ob-card" aria-labelledby="in-reasons"><div className="ob-head"><div><h2 id="in-reasons">Motivos de recusa</h2><p>Últimos 90 dias</p></div></div>
          {reasons.length ? <ul className="ranking-list">{reasons.map((row, index) => <li key={row.reason}><span>{index + 1}</span><strong>{row.reason}</strong><small>{Number(row.count)}x</small></li>)}</ul> : <div className="ob-ghost">Nenhuma recusa no período.</div>}</section>
        <section className="ob-card"><h2>Acordos</h2><span className="ob-big"><CountUp value={Number(insights.agreements.count)} /></span><p className="ob-quiet">{formatCents(Number(insights.agreements.total_cents))} renegociado · {formatCents(Number(insights.agreements.discount_cents))} em descontos</p></section>
        <section className="ob-card"><h2>Cancelamentos e devoluções</h2><span className="ob-big"><CountUp value={Number(insights.cancellations.sales)} /></span><p className="ob-quiet">venda(s) cancelada(s) · {Number(insights.cancellations.requests)} pedido(s) das lojas, {Number(insights.cancellations.returns)} de devolução</p></section>
      </div>

      <section className="ob-card" aria-labelledby="in-first"><div className="ob-head"><div><h2 id="in-first">Primeira parcela não paga</h2><p>Sinal precoce de inadimplência: contate logo</p></div><span className="ob-chip">{insights.first_unpaid.length}</span></div>
        {insights.first_unpaid.length === 0 ? <div className="ob-ghost">Nenhum cliente com a primeira parcela em atraso.</div> : <ul className="ob-list">{insights.first_unpaid.map((row) => <li key={row.application_id}><Link href={`/operador/solicitacoes/${row.application_id}`}><span className="ob-txt"><strong>{row.name}</strong><small>{row.store} · venceu {formatDay(row.due_on)}</small></span><b>{formatCents(Number(row.cents))}</b></Link></li>)}</ul>}
      </section>
    </>}
  </div>;
}
