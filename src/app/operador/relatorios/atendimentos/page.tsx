import { RankBars, SegmentBar } from "@/components/charts";
import Link from "next/link";
import { ErrorNote } from "@/components/ui";
import { CsvButton } from "@/components/operator/csv-button";
import { requireOperator } from "@/lib/operator/context";
import { selectAllPages, selectByIds } from "@/lib/queries/batch";
import { SUPPORT_CATEGORIES } from "@/lib/support-form-state";
import { todayInBrazil } from "@/lib/ui/labels";
import "./atendimentos.css";

const STATUS: Record<string, string> = { open: "Aberto", answered: "Respondido", closed: "Encerrado" };
const DAYS = 30;

const duration = (ms: number | null) => {
  if (ms === null) return "—";
  const minutes = Math.round(ms / 60_000);
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 48 * 60) return `${(Math.round(minutes / 6) / 10).toString().replace(".", ",")} h`;
  return `${(Math.round(minutes / 144) / 10).toString().replace(".", ",")} dias`;
};
const average = (values: number[]) => values.length ? values.reduce((total, value) => total + value, 0) / values.length : null;

type Agent = { requests: number; requestTimes: number[]; tickets: number; ticketTimes: number[] };

/** Customer-app requests and store support tickets of the last 30 days: status counts and response times, overall and per operator. */
export default async function ServiceReportPage() {
  const { client } = await requireOperator();
  const since = `${todayInBrazil(-DAYS)}T00:00:00-03:00`;
  const [{ data: requests, error: requestsError }, { data: tickets, error: ticketsError }, { data: team }] = await Promise.all([
    selectAllPages<{ id: string; status: string; created_at: string; responded_at: string | null; responded_by: string | null }>((from, to) => client.from("customer_requests").select("id, status, created_at, responded_at, responded_by").gte("created_at", since).order("id").range(from, to), 5000),
    selectAllPages<{ id: string; status: string; created_at: string; opened_by_operator: boolean; category: keyof typeof SUPPORT_CATEGORIES; store_id: string }>((from, to) => client.from("support_tickets").select("id, status, created_at, opened_by_operator, category, store_id").gte("created_at", since).order("id").range(from, to), 5000),
    client.rpc("operator_team"), // admin only; other roles see a short id instead of the e-mail
  ]);
  const storeTickets = (tickets ?? []).filter((row) => !row.opened_by_operator);
  const [{ data: messages, error: messagesError }, { data: stores, error: storesError }] = await Promise.all([
    selectByIds<{ ticket_id: string; author_id: string | null; created_at: string }>(client, "support_messages", "ticket_id, author_id, created_at", storeTickets.map((row) => row.id), "ticket_id", { from_operator: "true" }),
    selectByIds<{ id: string; name: string; city: string | null }>(client, "stores", "id, name, city", [...new Set(storeTickets.map(row => row.store_id))]),
  ]);
  const storeNames = new Map(stores.map(row => [row.id, [row.name, row.city].filter(Boolean).join(" · ")]));
  const rankedTickets = (key: "category" | "store_id", label: (id: string) => string) => {
    const totals = new Map<string, number>();
    for (const row of storeTickets) {
      const id = row[key] || "outro";
      totals.set(id, (totals.get(id) ?? 0) + 1);
    }
    return [...totals].sort((left, right) => right[1] - left[1]).slice(0, 8)
      .map(([id, total]) => ({ key: id, label: label(id), value: total, display: String(total) }));
  };
  const emailById = new Map(((team ?? []) as { user_id: string; email: string }[]).map((row) => [row.user_id, row.email]));
  const agentName = (id: string) => emailById.get(id) ?? `Operador …${id.slice(-6)}`;

  const agents = new Map<string, Agent>();
  const agent = (id: string) => agents.get(id) ?? agents.set(id, { requests: 0, requestTimes: [], tickets: 0, ticketTimes: [] }).get(id)!;
  const requestTimes: number[] = [];
  for (const row of requests ?? []) {
    if (!row.responded_at) continue;
    const ms = Date.parse(row.responded_at) - Date.parse(row.created_at);
    requestTimes.push(ms);
    if (row.responded_by) { const entry = agent(row.responded_by); entry.requests += 1; entry.requestTimes.push(ms); }
  }
  const firstReply = new Map<string, { author_id: string | null; created_at: string }>();
  for (const message of messages) {
    const current = firstReply.get(message.ticket_id);
    if (!current || message.created_at < current.created_at) firstReply.set(message.ticket_id, message);
  }
  const ticketTimes: number[] = [];
  for (const ticket of storeTickets) {
    const reply = firstReply.get(ticket.id);
    if (!reply) continue;
    const ms = Date.parse(reply.created_at) - Date.parse(ticket.created_at);
    ticketTimes.push(ms);
    if (reply.author_id) { const entry = agent(reply.author_id); entry.tickets += 1; entry.ticketTimes.push(ms); }
  }
  const count = (rows: { status: string }[] | null, status: string) => (rows ?? []).filter((row) => row.status === status).length;
  const summary = [
    { label: "Pedidos do app do cliente", rows: requests, avg: average(requestTimes), answered: requestTimes.length, note: "tempo até a resposta registrada mais recente" },
    { label: "Suporte das lojas", rows: tickets, avg: average(ticketTimes), answered: ticketTimes.length, note: "tempo até a 1ª mensagem do operador (chamados abertos pela loja)" },
  ];

  const agentRows = [...agents.entries()].sort((a, b) => (b[1].requests + b[1].tickets) - (a[1].requests + a[1].tickets));
  return <div className="page-content ob-page at-page">
    <header className="ob-hello">
      <div><p>Pedidos dos clientes e chamados de suporte das lojas abertos nos últimos {DAYS} dias.</p><h1>Atendimentos</h1></div>
      <div className="ob-acts"><CsvButton filename="atendimentos-30-dias.csv" label="Exportar por operador" rows={[["Operador", "Pedidos respondidos", "Tempo médio (pedidos)", "Chamados (1ª resposta)", "Tempo médio (chamados)"], ...agentRows.map(([id, row]) => [agentName(id), String(row.requests), duration(average(row.requestTimes)), String(row.tickets), duration(average(row.ticketTimes))])]} /><Link className="ob-btn is-dark" href="/operador/relatorios">Relatórios financeiros</Link></div>
    </header>
    {(requestsError || ticketsError || messagesError || storesError) && <ErrorNote retry>Não foi possível carregar todos os atendimentos.</ErrorNote>}

    <div className="archive-band">
      <section className="ob-card om-rise">{summary.map((row) => <SegmentBar key={row.label} title={row.label} caption={`${row.rows?.length ?? 0} no período · média ${duration(row.avg)}`} parts={Object.entries(STATUS).map(([status, label], slot) => ({ label, value: count(row.rows, status), display: String(count(row.rows, status)), color: ["var(--chart-3)", "var(--chart-1)", "var(--chart-2)", "var(--muted)"][slot % 4] }))} />)}</section>
      <section className="ob-card"><RankBars title="Quem mais respondeu" empty="Nenhuma resposta de operador no período." rows={[...agents.entries()].map(([id, row]) => ({ key: id, label: agentName(id), value: row.requests + row.tickets, display: `${row.requests + row.tickets} resposta(s)` })).sort((a, b) => b.value - a.value).slice(0, 8)} />
        <dl className="at-facts">
          <div><dt>Respostas no período</dt><dd>{requestTimes.length + ticketTimes.length}</dd></div>
          <div><dt>Ainda em aberto</dt><dd>{count(requests, "open") + count(tickets, "open")}</dd></div>
          <div><dt>Operadores que responderam</dt><dd>{agents.size}</dd></div>
        </dl></section>
    </div>
    <section className="ob-card">
      <div className="ob-head"><div><h2>Por situação</h2><p>Quantidade aberta em cada canal e tempo médio de resposta</p></div></div>
      <div className="overflow-x-auto"><table className="data-table min-w-[760px]">
        <thead><tr><th>Canal</th><th>Total</th>{Object.values(STATUS).map((label) => <th key={label}>{label}</th>)}<th>Tempo médio de resposta</th></tr></thead>
        <tbody>{summary.map((row) => <tr key={row.label}>
          <td className="font-semibold">{row.label}<small>{row.note}</small></td>
          <td>{row.rows?.length ?? 0}</td>
          {Object.keys(STATUS).map((status) => <td key={status}>{count(row.rows, status)}</td>)}
          <td className="font-bold">{duration(row.avg)}<small>{row.answered} respondido(s)</small></td>
        </tr>)}</tbody>
      </table></div>
    </section>

    <section className="ob-card">
      <div className="ob-head"><div><h2>Por operador</h2><p>Quem respondeu cada pedido e quem deu a primeira resposta em cada chamado</p></div></div>
      {agents.size === 0 ? <div className="ob-ghost">Nenhuma resposta de operador no período. As respostas aparecem aqui quando alguém atender um pedido ou chamado.</div> : <div className="overflow-x-auto"><table className="data-table min-w-[720px]">
        <thead><tr><th>Operador</th><th>Pedidos respondidos</th><th>Tempo médio (pedidos)</th><th>Chamados (1ª resposta)</th><th>Tempo médio (chamados)</th></tr></thead>
        <tbody>{agentRows.map(([id, row]) => <tr key={id}>
          <td className="font-semibold">{agentName(id)}</td>
          <td>{row.requests}</td><td>{duration(average(row.requestTimes))}</td>
          <td>{row.tickets}</td><td>{duration(average(row.ticketTimes))}</td>
        </tr>)}</tbody>
      </table></div>}
    </section>
    {!ticketsError && <div className="archive-band">
      <section className="ob-card"><RankBars title="Chamados por categoria" empty="As categorias aparecem quando uma loja abre um chamado."
        rows={rankedTickets("category", id => Object.hasOwn(SUPPORT_CATEGORIES, id) ? SUPPORT_CATEGORIES[id as keyof typeof SUPPORT_CATEGORIES] : "Outro")} /></section>
      {!storesError && <section className="ob-card"><RankBars title="Chamados por loja e filial" empty="Nenhuma loja abriu chamado no período."
        rows={rankedTickets("store_id", id => storeNames.get(id) ?? "Loja")} /></section>}
    </div>}
    <p className="page-footnote">Até 5.000 registros por canal. O nome do operador aparece só para administradores; os demais veem o final do identificador.</p>
  </div>;
}
