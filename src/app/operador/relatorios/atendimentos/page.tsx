import Link from "next/link";
import { z } from "zod";
import { RankBars, SegmentBar } from "@/components/charts";
import { CsvButton } from "@/components/operator/csv-button";
import { ErrorNote } from "@/components/ui";
import { requireOperator } from "@/lib/operator/context";
import { SUPPORT_CATEGORIES, supportCategory } from "@/lib/support-form-state";
import "./atendimentos.css";

const STATUS = [
  { key: "open", label: "Aberto", color: "var(--chart-3)" },
  { key: "answered", label: "Respondido", color: "var(--chart-1)" },
  { key: "closed", label: "Encerrado", color: "var(--chart-2)" },
] as const;
const DAYS = 30;
const count = z.number().int().nonnegative();
const responseTime = z.number().nullable();
const summary = z.object({ total: count, open: count, answered: count, closed: count, response_count: count, average_ms: responseTime });
const serviceReport = z.object({
  requests: summary,
  tickets: summary,
  agents: z.array(z.object({ label: z.string(), requests: count, request_average_ms: responseTime, tickets: count, ticket_average_ms: responseTime })),
  categories: z.array(z.object({ key: z.string(), total: count })).max(8),
  stores: z.array(z.object({ label: z.string(), total: count })).max(8),
});

const duration = (ms: number | null) => {
  if (ms === null) return "—";
  const minutes = Math.round(ms / 60_000);
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 48 * 60) return `${(Math.round(minutes / 6) / 10).toString().replace(".", ",")} h`;
  return `${(Math.round(minutes / 144) / 10).toString().replace(".", ",")} dias`;
};

/** Status counts and response times for customer requests and store support tickets opened in the last 30 days. */
export default async function ServiceReportPage() {
  const { client } = await requireOperator();
  const { data, error } = await client.rpc("operator_service_report");
  const parsed = serviceReport.safeParse(data);
  const report = !error && parsed.success ? parsed.data : null;

  return <div className="page-content ob-page at-page">
    <header className="ob-hello">
      <div><p>Pedidos dos clientes e chamados de suporte das lojas abertos nos últimos {DAYS} dias.</p><h1>Atendimentos</h1></div>
      <div className="ob-acts">
        {report && <CsvButton filename="atendimentos-30-dias.csv" label="Exportar por operador" rows={[
          ["Operador", "Pedidos respondidos", "Tempo médio (pedidos)", "Chamados (1ª resposta)", "Tempo médio (chamados)"],
          ...report.agents.map(row => [row.label, String(row.requests), duration(row.request_average_ms), String(row.tickets), duration(row.ticket_average_ms)]),
        ]} />}
        <Link className="ob-btn is-dark" href="/operador/relatorios">Relatórios financeiros</Link>
      </div>
    </header>
    {report ? <ReportSections report={report} /> : <ErrorNote retry>Não foi possível carregar os atendimentos.</ErrorNote>}
  </div>;
}

function ReportSections({ report }: { report: z.infer<typeof serviceReport> }) {
  const { requests, tickets, agents, categories, stores } = report;
  const channels = [
    { label: "Pedidos do app do cliente", metrics: requests, note: "tempo até a resposta registrada mais recente" },
    { label: "Suporte das lojas", metrics: tickets, note: "tempo até a 1ª mensagem do operador (chamados abertos pela loja)" },
  ];

  return <>
    <div className="archive-band">
      <section className="ob-card om-rise">{channels.map(({ label, metrics }) => <SegmentBar key={label} title={label}
        caption={`${metrics.total} no período · média ${duration(metrics.average_ms)}`}
        parts={STATUS.map(({ key, label, color }) => ({ label, value: metrics[key], display: String(metrics[key]), color }))} />)}</section>
      <section className="ob-card"><RankBars title="Quem mais respondeu" empty="Nenhuma resposta de operador no período."
        rows={agents.slice(0, 8).map((row, index) => ({ key: String(index), label: row.label, value: row.requests + row.tickets, display: `${row.requests + row.tickets} resposta(s)` }))} />
        <dl className="at-facts">
          <div><dt>Respostas no período</dt><dd>{requests.response_count + tickets.response_count}</dd></div>
          <div><dt>Ainda em aberto</dt><dd>{requests.open + tickets.open}</dd></div>
          <div><dt>Operadores que responderam</dt><dd>{agents.length}</dd></div>
        </dl></section>
    </div>
    <section className="ob-card">
      <div className="ob-head"><div><h2>Por situação</h2><p>Quantidade aberta em cada canal e tempo médio de resposta</p></div></div>
      <div className="overflow-x-auto"><table className="data-table min-w-[760px]">
        <thead><tr><th>Canal</th><th>Total</th>{STATUS.map(({ key, label }) => <th key={key}>{label}</th>)}<th>Tempo médio de resposta</th></tr></thead>
        <tbody>{channels.map(({ label, metrics, note }) => <tr key={label}>
          <td className="font-semibold">{label}<small>{note}</small></td>
          <td>{metrics.total}</td>
          {STATUS.map(({ key }) => <td key={key}>{metrics[key]}</td>)}
          <td className="font-bold">{duration(metrics.average_ms)}<small>{metrics.response_count} respondido(s)</small></td>
        </tr>)}</tbody>
      </table></div>
    </section>
    <section className="ob-card">
      <div className="ob-head"><div><h2>Por operador</h2><p>Quem respondeu cada pedido e quem deu a primeira resposta em cada chamado</p></div></div>
      {agents.length === 0 ? <div className="ob-ghost">Nenhuma resposta de operador no período. As respostas aparecem aqui quando alguém atender um pedido ou chamado.</div> : <div className="overflow-x-auto"><table className="data-table min-w-[720px]">
        <thead><tr><th>Operador</th><th>Pedidos respondidos</th><th>Tempo médio (pedidos)</th><th>Chamados (1ª resposta)</th><th>Tempo médio (chamados)</th></tr></thead>
        <tbody>{agents.map((row, index) => <tr key={index}>
          <td className="font-semibold">{row.label}</td>
          <td>{row.requests}</td><td>{duration(row.request_average_ms)}</td>
          <td>{row.tickets}</td><td>{duration(row.ticket_average_ms)}</td>
        </tr>)}</tbody>
      </table></div>}
    </section>
    <div className="archive-band">
      <section className="ob-card"><RankBars title="Chamados por categoria" empty="As categorias aparecem quando uma loja abre um chamado."
        rows={categories.map(({ key, total }) => ({ key, label: SUPPORT_CATEGORIES[supportCategory(key) ?? "outro"], value: total, display: String(total) }))} /></section>
      <section className="ob-card"><RankBars title="Chamados por loja e filial" empty="Nenhuma loja abriu chamado no período."
        rows={stores.map(({ label, total }, index) => ({ key: String(index), label, value: total, display: String(total) }))} /></section>
    </div>
    <p className="page-footnote">O e-mail do operador aparece só para administradores. Os outros operadores veem o final do identificador.</p>
  </>;
}
