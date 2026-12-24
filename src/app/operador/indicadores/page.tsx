import Link from "next/link";
import { AdminAlert, AdminEmpty, AdminHeading, AdminMetric, AdminMetrics, AdminPanel, AdminScreen, AdminTable } from "@/components/operator/admin-ui";
import { AdminCsvButton } from "@/components/operator/admin-csv-button";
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

const monthStart = () => { const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date()); return new Date(`${today.slice(0, 8)}01T00:00:00-03:00`).toISOString(); };
const monthProgress = () => { const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date()); const [year, month, day] = today.split("-").map(Number); return { day, daysInMonth: new Date(Date.UTC(year, month, 0)).getUTCDate() }; };
const WEEKDAYS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const CHANNELS: Record<string, string> = { phone: "Ligação", whatsapp: "WhatsApp", email: "E-mail", sms: "SMS", in_person: "Presencial", other: "Outro" };
const pct = (part: number, total: number) => total ? `${Math.round(part / total * 100)}%` : "—";
const count = new Intl.NumberFormat("pt-BR");

export default async function OperatorInsightsPage({ searchParams }: { searchParams: Promise<{ periodo?: string; ordem?: string; direcao?: string }> }) {
  const { client } = await requireOperator();
  const { periodo: requested, ordem, direcao } = await searchParams;
  const days = ["7", "30", "90"].includes(requested ?? "") ? Number(requested) : 30;
  const [{ data, error }, { data: statsData, error: statsError }, { data: recovery, error: recoveryError }, { data: concentration, error: concentrationError }] = await Promise.all([
    client.rpc("operator_insights", { p_days: days }), client.rpc("analyst_stats"), client.rpc("collection_recovery", { p_days: days }), client.rpc("risk_concentration"),
  ]);
  const rec = recovery as { contacted_sales: number; recovered_sales: number; recovered_cents: number; by_channel: Record<string, number> } | null;
  const risk = (concentration ?? []) as { store_id: string; name: string; open_cents: number; share: number }[];
  const { data: goalRow, error: goalError } = await client.from("platform_settings").select("operation_goal_cents").eq("singleton", true).maybeSingle();
  const { data: monthSales, error: monthError } = await client.rpc("sales_since_summary", { p_since: monthStart(), p_store_id: null }).maybeSingle<{ sale_count: number; amount_cents: number }>();
  const monthCents = Number(monthSales?.amount_cents ?? 0);
  const { day, daysInMonth } = monthProgress();
  const projected = Math.round(monthCents / Math.max(1, day) * daysInMonth);
  const goal = goalRow?.operation_goal_cents ? Number(goalRow.operation_goal_cents) : null;
  const reasons = ((statsData as { refusal_reasons?: { reason: string; count: number }[] } | null)?.refusal_reasons ?? []);
  const insights = data as Insights | null;
  const funnel = insights?.funnel;
  const steps = funnel ? [["Fichas online", Number(funnel.forms)], ["Enviadas", Number(funnel.submitted)], ["Aprovadas", Number(funnel.approved)], ["Vendas", Number(funnel.sales)], ["Quitadas", Number(funnel.paid_off)]] as const : [];
  const hours = insights ? Object.entries(insights.by_hour).map(([hour, value]) => [Number(hour), Number(value)] as const).sort((a, b) => a[0] - b[0]) : [];
  type StoreStat = Insights["by_store"][number];
  const sorts: Record<string, (row: StoreStat) => number> = { fichas: (row) => Number(row.forms), enviadas: (row) => Number(row.submitted), aprovacao: (row) => Number(row.approved) + Number(row.rejected) ? Number(row.approved) / (Number(row.approved) + Number(row.rejected)) : -1 };
  const order = typeof ordem === "string" && Object.hasOwn(sorts, ordem) ? ordem : "";
  const direction = direcao === "asc" ? "asc" : "desc";
  const sortState = (key: string) => order === key ? direction === "asc" ? "ascending" : "descending" : undefined;
  const byStore = order && insights ? [...insights.by_store].sort((a, b) => (direction === "asc" ? 1 : -1) * (sorts[order](a) - sorts[order](b))) : insights?.by_store ?? [];
  const sortHref = (key: string) => `/operador/indicadores?${new URLSearchParams({ periodo: String(days), ordem: key, direcao: order === key && direction === "desc" ? "asc" : "desc" })}`;
  const monthPct = goal ? Math.round(monthCents / goal * 100) : 0;
  const projectedPct = goal ? Math.round(projected / goal * 100) : 0;
  const recoveredPct = rec && Number(rec.contacted_sales) ? Math.round(Number(rec.recovered_sales) / Number(rec.contacted_sales) * 100) : 0;
  const approvalPct = funnel && Number(funnel.submitted) ? Math.round(Number(funnel.approved) / Number(funnel.submitted) * 100) : 0;
  const salesPct = funnel && Number(funnel.approved) ? Math.round(Number(funnel.sales) / Number(funnel.approved) * 100) : 0;
  const failed = [[statsError, "motivos de recusa"], [recoveryError, "recuperação da cobrança"], [concentrationError, "concentração de risco"], [goalError, "meta do mês"]].filter(([failure]) => failure).map(([, label]) => label);
  const storeCsv = [["Loja", "Fichas", "Enviadas", "Aprovadas", "Recusadas"], ...byStore.map((row) => [row.store, String(row.forms), String(row.submitted), String(row.approved), String(row.rejected)])];
  const hasReadFailure = Boolean(error || monthError || failed.length);

  return <AdminScreen>
    <AdminHeading eyebrow="Operação · Desempenho" title="Indicadores da operação" description="Funil, atividade por loja e sinais para orientar o trabalho da equipe."
      actions={<AdminCsvButton filename={`indicadores-por-loja-${days}d.csv`} label="Exportar lojas" rows={storeCsv} />} />
    <form className="a2-filter-form" method="get" aria-label="Filtrar período">
      <label className="a2-field" htmlFor="insight-period"><span>Período</span><select id="insight-period" name="periodo" defaultValue={String(days)}>{[7, 30, 90].map((n) => <option key={n} value={n}>Últimos {n} dias</option>)}</select></label>
      {order && <><input type="hidden" name="ordem" value={order} /><input type="hidden" name="direcao" value={direction} /></>}
      <button className="a2-button is-primary" type="submit">Aplicar</button>
    </form>
    {hasReadFailure ? <AdminAlert tone="danger">Não foi possível carregar os indicadores completos. Atualize a página para tentar novamente.</AdminAlert> : <>
    <AdminMetrics>
      <AdminMetric label="Vendas no mês" value={monthError ? "Indisponível" : formatCents(monthCents)} hint={goal ? `${monthPct}% da meta · projeção ${formatCents(projected)} (${projectedPct}%)` : `Projeção para o mês: ${formatCents(projected)}`} />
      <AdminMetric label="Aprovação" value={funnel ? `${approvalPct}%` : "—"} hint={funnel ? `${count.format(Number(funnel.approved))} aprovadas de ${count.format(Number(funnel.submitted))} enviadas` : "Sem dados do período"} />
      <AdminMetric label="Aprovadas que viraram venda" value={funnel ? `${salesPct}%` : "—"} hint={funnel ? `${count.format(Number(funnel.sales))} vendas de ${count.format(Number(funnel.approved))} aprovadas` : "Sem dados do período"} />
      <AdminMetric label="Recuperação da cobrança" value={rec ? `${recoveredPct}%` : "—"} hint={rec ? `${count.format(Number(rec.recovered_sales))} de ${count.format(Number(rec.contacted_sales))} vendas pagas em até 7 dias` : "Sem contatos no período"} />
    </AdminMetrics>
    {!goal && <AdminAlert tone="info">Defina a meta mensal na página <Link className="a2-text-link" href="/operador/fechamento">Fechamento</Link>.</AdminAlert>}
    {rec && Object.keys(rec.by_channel).length > 0 && <AdminPanel title="Cobranças por canal" description={`Recuperados em até sete dias: ${formatCents(Number(rec.recovered_cents))}.`}><p className="a2-muted">{Object.entries(rec.by_channel).map(([channel, value]) => `${CHANNELS[channel] ?? channel}: ${count.format(Number(value))}`).join(" · ")}</p></AdminPanel>}

    {error || !insights ? <AdminAlert tone="danger">Não foi possível calcular os indicadores. Atualize a página para tentar novamente.</AdminAlert> : <>
      <AdminPanel title={`Funil · últimos ${days} dias`} description="Da ficha online à quitação. Cada etapa tem seu próprio volume no período.">
        <AdminTable label="Etapas do funil de vendas"><thead><tr><th>Etapa</th><th>Volume</th><th>Conversão sobre a etapa anterior</th></tr></thead><tbody>{steps.map(([label, value], index) => <tr key={label}><td>{label}</td><td>{count.format(value)}</td><td>{index === 0 || Number(steps[index - 1][1]) === 0 ? "—" : pct(value, Number(steps[index - 1][1]))}</td></tr>)}</tbody></AdminTable>
      </AdminPanel>
      <AdminPanel title="Alertas operacionais" description="Lojas que podem precisar de contato e cadastros que podem impedir a comunicação.">
        {insights.refusal_alerts.length + insights.inactive_stores.length === 0 && insights.contacts_to_fix === 0 ? <AdminEmpty title="Nenhum alerta neste momento" /> : <ul className="a2-plain-list">
          {insights.refusal_alerts.map((row) => <li key={`refusal-${row.id}`}><Link className="a2-text-link" href={`/operador/lojas/${row.id}`}>{row.name}</Link><span>{Number(row.rejected)} de {Number(row.decided)} decisões foram recusadas.</span></li>)}
          {insights.inactive_stores.map((row) => <li key={`inactive-${row.id}`}><Link className="a2-text-link" href={`/operador/lojas/${row.id}`}>{row.name}</Link><span>Sem solicitações há mais de 30 dias{row.last ? ` · última em ${formatDateTime(row.last)}` : " · nunca enviou"}.</span></li>)}
          {insights.contacts_to_fix > 0 && <li><span>{count.format(insights.contacts_to_fix)} clientes com telefone ou e-mail inválido.</span><Link className="a2-text-link" href="/operador/contatos-invalidos">Ver contatos</Link></li>}
        </ul>}
      </AdminPanel>
      <AdminPanel title="Desempenho por loja" description="Quantidade de fichas, envios e taxa de aprovação. Selecione um cabeçalho para ordenar.">
        {byStore.length === 0 ? <AdminEmpty title="Nenhuma ficha ou solicitação no período" /> : <AdminTable label="Indicadores por loja"><thead><tr><th>Loja</th><th aria-sort={sortState("fichas")}><Link className="a2-text-link" href={sortHref("fichas")}>Fichas</Link></th><th aria-sort={sortState("enviadas")}><Link className="a2-text-link" href={sortHref("enviadas")}>Enviadas</Link></th><th aria-sort={sortState("aprovacao")}><Link className="a2-text-link" href={sortHref("aprovacao")}>Aprovação</Link></th></tr></thead><tbody>{byStore.map((row) => <tr key={row.store_id ?? row.store}><td>{row.store_id ? <Link className="a2-text-link" href={`/operador/lojas/${row.store_id}`}>{row.store}</Link> : row.store}</td><td>{count.format(Number(row.forms))}</td><td>{count.format(Number(row.submitted))}</td><td>{Number(row.approved) + Number(row.rejected) ? pct(Number(row.approved), Number(row.approved) + Number(row.rejected)) : "—"}</td></tr>)}</tbody></AdminTable>}
      </AdminPanel>
      <div className="a2-two-column">
        <AdminPanel title="Horários e dias de entrada" description="Volume de solicitações por hora e dia da semana.">
          {hours.length ? <><AdminTable label="Solicitações por hora"><thead><tr><th>Hora</th><th>Solicitações</th></tr></thead><tbody>{hours.map(([hour, value]) => <tr key={hour}><td>{String(hour).padStart(2, "0")}:00</td><td>{count.format(value)}</td></tr>)}</tbody></AdminTable><p className="a2-muted">{Object.entries(insights.by_weekday).sort((a, b) => Number(b[1]) - Number(a[1])).map(([weekday, value]) => `${WEEKDAYS[Number(weekday)]}: ${count.format(Number(value))}`).join(" · ")}</p></> : <AdminEmpty title="Sem solicitações no período" />}
        </AdminPanel>
        <AdminPanel title="Cidades com mais vendas">
          {insights.by_city.length ? <ol className="a2-ranking-list">{insights.by_city.map((row) => <li key={row.city}><strong>{row.city}</strong><span>{count.format(Number(row.sales))} vendas · {formatCents(Number(row.cents))}</span></li>)}</ol> : <AdminEmpty title="Nenhuma venda no período" />}
        </AdminPanel>
      </div>
      <div className="a2-two-column">
        <AdminPanel title="Ticket médio por segmento">
          {insights.by_segment.length ? <AdminTable label="Vendas por segmento"><thead><tr><th>Segmento</th><th>Vendas</th><th>Ticket médio</th></tr></thead><tbody>{insights.by_segment.map((row) => <tr key={row.segment}><td>{STORE_SEGMENTS[row.segment] ?? row.segment}</td><td>{count.format(Number(row.sales))}</td><td>{formatCents(Number(row.avg_cents))}</td></tr>)}</tbody></AdminTable> : <AdminEmpty title="Nenhuma venda no período" />}
        </AdminPanel>
        <AdminPanel title="Concentração de risco" description="Saldo aberto por loja e participação na carteira.">
          {risk.length ? <AdminTable label="Concentração de saldo em aberto"><thead><tr><th>Loja</th><th>Saldo aberto</th><th>Participação</th></tr></thead><tbody>{risk.map((row) => <tr key={row.store_id}><td><Link className="a2-text-link" href={`/operador/lojas/${row.store_id}`}>{row.name}</Link></td><td>{formatCents(Number(row.open_cents))}</td><td>{pct(Number(row.share), 1)}{Number(row.share) > 0.4 ? " · alta" : ""}</td></tr>)}</tbody></AdminTable> : <AdminEmpty title="Sem saldo aberto nas lojas" />}
        </AdminPanel>
      </div>
      <div className="a2-two-column">
        <AdminPanel title="Motivos de recusa" description="Últimos 90 dias.">
          {reasons.length ? <AdminTable label="Motivos de recusa"><thead><tr><th>Motivo</th><th>Ocorrências</th></tr></thead><tbody>{reasons.map((row) => <tr key={row.reason}><td>{row.reason}</td><td>{count.format(Number(row.count))}</td></tr>)}</tbody></AdminTable> : <AdminEmpty title="Nenhuma recusa no período" />}
        </AdminPanel>
        <AdminPanel title="Acordos e cancelamentos">
          <AdminMetrics><AdminMetric label="Acordos" value={count.format(Number(insights.agreements.count))} hint={`${formatCents(Number(insights.agreements.total_cents))} renegociados · ${formatCents(Number(insights.agreements.discount_cents))} em descontos`} /><AdminMetric label="Vendas canceladas" value={count.format(Number(insights.cancellations.sales))} hint={`${Number(insights.cancellations.requests)} pedidos de cancelamento · ${Number(insights.cancellations.returns)} devoluções`} /></AdminMetrics>
        </AdminPanel>
      </div>
      <AdminPanel title="Primeira parcela não paga" description="Sinal antecipado de atraso para priorizar o contato de cobrança.">
        {insights.first_unpaid.length === 0 ? <AdminEmpty title="Nenhum cliente com a primeira parcela em atraso" /> : <AdminTable label="Primeiras parcelas vencidas"><thead><tr><th>Cliente</th><th>Loja</th><th>Vencimento</th><th>Valor</th><th>Ficha</th></tr></thead><tbody>{insights.first_unpaid.map((row) => <tr key={row.application_id}><td>{row.name}</td><td>{row.store}</td><td>{formatDay(row.due_on)}</td><td>{formatCents(Number(row.cents))}</td><td><Link className="a2-text-link" href={`/operador/solicitacoes/${row.application_id}`}>Abrir ficha</Link></td></tr>)}</tbody></AdminTable>}
      </AdminPanel>
    </>}
    </>}
  </AdminScreen>;
}
