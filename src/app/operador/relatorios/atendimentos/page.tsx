import Link from "next/link";
import { z } from "zod";
import { AdminCsvButton } from "@/components/operator/admin-csv-button";
import { AdminAlert, AdminMetric, AdminMetrics, AdminPanel, AdminScreen, AdminTable, AdminHeading } from "@/components/operator/admin-ui";
import { requireOperator } from "@/lib/operator/context";
import { SUPPORT_CATEGORIES, supportCategory } from "@/lib/support-form-state";
import "./operator-service-report.css";

const DAYS = 30;
const count = z.number().int().nonnegative();
const duration = (ms: number | null) => {
  if (ms === null) return "—";
  const minutes = Math.round(ms / 60_000);
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 48 * 60) return `${(Math.round(minutes / 6) / 10).toString().replace(".", ",")} h`;
  return `${(Math.round(minutes / 144) / 10).toString().replace(".", ",")} dias`;
};
const summary = z.object({ total: count, open: count, answered: count, closed: count, response_count: count, average_ms: z.number().nullable() });
const serviceReport = z.object({
  requests: summary, tickets: summary,
  agents: z.array(z.object({ label: z.string(), requests: count, request_average_ms: z.number().nullable(), tickets: count, ticket_average_ms: z.number().nullable() })),
  categories: z.array(z.object({ key: z.string(), total: count })).max(8), stores: z.array(z.object({ label: z.string(), total: count })).max(8),
});

export default async function ServiceReportPage() {
  const { client } = await requireOperator();
  const { data, error } = await client.rpc("operator_service_report");
  const parsed = serviceReport.safeParse(data);
  const report = !error && parsed.success ? parsed.data : null;
  const csvRows = report ? [["Operador", "Pedidos respondidos", "Tempo médio (pedidos)", "Chamados com primeira resposta", "Tempo médio (chamados)"], ...report.agents.map((row) => [row.label, String(row.requests), duration(row.request_average_ms), String(row.tickets), duration(row.ticket_average_ms)])] : [];
  const categories = report?.categories ?? [];
  const stores = report?.stores ?? [];
  const channels = report ? [{ label: "Pedidos do app do cliente", metrics: report.requests, note: "Tempo até a resposta registrada mais recente." }, { label: "Suporte das lojas", metrics: report.tickets, note: "Tempo até a primeira resposta do operador." }] : [];

  return <AdminScreen>
    <AdminHeading eyebrow="Relatórios · Atendimento" title="Atendimentos" description={`Pedidos de clientes e chamados de lojas abertos nos últimos ${DAYS} dias.`} actions={<>{report && <AdminCsvButton filename="atendimentos-30-dias.csv" label="Exportar por operador" rows={csvRows} />}<Link className="a2-button" href="/operador/relatorios">Relatórios financeiros</Link></>} />
    {!report ? <AdminAlert tone="danger">Não foi possível carregar os atendimentos.</AdminAlert> : <>
      <AdminMetrics><AdminMetric label="Pedidos de clientes" value={report.requests.total} hint={`${report.requests.open} abertos · média ${duration(report.requests.average_ms)}`} /><AdminMetric label="Chamados de lojas" value={report.tickets.total} hint={`${report.tickets.open} abertos · média ${duration(report.tickets.average_ms)}`} /><AdminMetric label="Respostas registradas" value={report.requests.response_count + report.tickets.response_count} hint={`${report.agents.length} operadores responderam`} /></AdminMetrics>
      <AdminPanel title="Volume por canal" description="Situação atual dos registros do período e média até a resposta."><AdminTable label="Atendimentos por canal"><thead><tr><th>Canal</th><th>Total</th><th>Aberto</th><th>Respondido</th><th>Encerrado</th><th>Tempo médio</th></tr></thead><tbody>{channels.map(({ label, metrics, note }) => <tr key={label}><td><strong>{label}</strong><small>{note}</small></td><td>{metrics.total}</td><td>{metrics.open}</td><td>{metrics.answered}</td><td>{metrics.closed}</td><td>{duration(metrics.average_ms)}<small>{metrics.response_count} resposta(s)</small></td></tr>)}</tbody></AdminTable></AdminPanel>
      <AdminPanel title="Respostas por operador" description="Pedidos respondidos e primeira resposta em chamados de lojas.">{report.agents.length ? <AdminTable label="Atendimentos por operador"><thead><tr><th>Operador</th><th>Pedidos respondidos</th><th>Tempo médio</th><th>Chamados respondidos</th><th>Tempo médio</th></tr></thead><tbody>{report.agents.map((row, index) => <tr key={`${row.label}:${index}`}><td><strong>{row.label}</strong></td><td>{row.requests}</td><td>{duration(row.request_average_ms)}</td><td>{row.tickets}</td><td>{duration(row.ticket_average_ms)}</td></tr>)}</tbody></AdminTable> : <p className="a2-muted">Nenhuma resposta de operador no período.</p>}</AdminPanel>
      <div className="a2-service-breakdown">
        <AdminPanel title="Chamados por categoria">{categories.length ? <AdminTable label="Chamados por categoria"><thead><tr><th>Categoria</th><th>Chamados</th></tr></thead><tbody>{categories.map(({ key, total }) => <tr key={key}><td>{SUPPORT_CATEGORIES[supportCategory(key) ?? "outro"]}</td><td>{total}</td></tr>)}</tbody></AdminTable> : <p className="a2-muted">As categorias aparecem quando lojas abrem chamados.</p>}</AdminPanel>
        <AdminPanel title="Chamados por loja e filial">{stores.length ? <AdminTable label="Chamados por loja"><thead><tr><th>Loja</th><th>Chamados</th></tr></thead><tbody>{stores.map(({ label, total }, index) => <tr key={`${label}:${index}`}><td>{label}</td><td>{total}</td></tr>)}</tbody></AdminTable> : <p className="a2-muted">Nenhuma loja abriu chamado no período.</p>}</AdminPanel>
      </div>
      <p className="a2-muted">O relatório mostra o nome do operador somente para administradores; os demais veem o identificador parcial.</p>
    </>}
  </AdminScreen>;
}
