import Link from "next/link";
import { z } from "zod";
import { AdminAlert, AdminEmpty, AdminHeading, AdminMetric, AdminMetrics, AdminPanel, AdminScreen, AdminTable } from "@/components/operator/admin-ui";
import { requireOperatorPermission } from "@/lib/operator/context";
import { isPreviewMode } from "@/lib/preview/client";
import { formatCents, formatDay, todayInBrazil } from "@/lib/ui/labels";

const PERIODS = ["7", "30", "90"] as const;
const deadlineSchema = z.object({ credit: z.number(), support: z.number(), collection: z.number() });
const rowSchema = z.array(z.object({ user_id: z.uuid(), display_name: z.string(), active: z.boolean(), contacts: z.number(), promises: z.number(), recovered_installments: z.number(), recovered_cents: z.number() }));
const QUEUES = [
  { key: "credit", label: "Análise de crédito", href: "/operador/fila?filtro=aguardando" },
  { key: "support", label: "Suporte às lojas", href: "/operador/suporte?filtro=responder" },
  { key: "collection", label: "Retornos de cobrança", href: "/operador/cobranca-hoje" },
] as const;

export default async function OperatorCollectionProductivity({ searchParams }: { searchParams: Promise<{ periodo?: string }> }) {
  const { client } = await requireOperatorPermission("admin");
  const [params, preview] = await Promise.all([searchParams, isPreviewMode()]);
  const parsed = z.enum(PERIODS).safeParse(params.periodo);
  const period = parsed.success ? parsed.data : "30";
  const to = todayInBrazil();
  const start = new Date(`${to}T12:00:00Z`);
  start.setUTCDate(start.getUTCDate() - Number(period) + 1);
  const from = start.toISOString().slice(0, 10);
  const [productivity, deadlines] = preview ? [null, null] : await Promise.all([
    client.rpc("operator_collection_productivity", { p_from: from, p_to: to }), client.rpc("operator_queue_deadline_alerts"),
  ]);
  const rows = rowSchema.safeParse(productivity?.data);
  const alerts = deadlineSchema.safeParse(deadlines?.data);
  return <AdminScreen>
    <AdminHeading eyebrow="Equipe · Desempenho" title="Produtividade e prazos" description="Acompanhe retornos registrados pela equipe e prazos das filas." actions={<Link className="a2-button" href="/operador/equipe">Voltar à equipe</Link>} />
    {preview ? <AdminAlert tone="info">Entre na conta da operação para consultar esses indicadores.</AdminAlert> : <>
      <AdminPanel title="Prazos das filas" description="Itens com o prazo de resposta vencido e atalhos para tratá-los.">
        {!alerts.success ? <AdminAlert tone="danger">Não foi possível consultar os prazos.</AdminAlert> : <AdminTable label="Prazos vencidos por fila"><thead><tr><th>Fila</th><th>Itens vencidos</th><th>Ação</th></tr></thead><tbody>{QUEUES.map((queue) => <tr key={queue.key}><td>{queue.label}</td><td>{alerts.data[queue.key] > 0 ? <strong>{alerts.data[queue.key]}</strong> : "Em dia"}</td><td><Link className="a2-text-link" href={queue.href}>Abrir fila</Link></td></tr>)}</tbody></AdminTable>}
      </AdminPanel>
      <AdminPanel title="Cobrança por pessoa" description={`Período de ${formatDay(from)} a ${formatDay(to)} · horário de Brasília.`}>
        <form className="a2-filter-form" method="get"><label className="a2-field" htmlFor="collection-period"><span>Período</span><select id="collection-period" name="periodo" defaultValue={period}>{PERIODS.map((value) => <option value={value} key={value}>Últimos {value} dias</option>)}</select></label><button className="a2-button is-primary" type="submit">Aplicar</button></form>
        <p className="a2-muted">O pagamento é atribuído à promessa mais recente registrada até sete dias antes da quitação. Cada parcela conta uma vez e precisa ter autor e valor registrados.</p>
        {!rows.success ? <AdminAlert tone="danger">Não foi possível consultar a produtividade.</AdminAlert> : rows.data.length === 0 ? <AdminEmpty title="Nenhum registro atribuído neste período" /> : <>
          <AdminMetrics><AdminMetric label="Pessoas com atividade" value={String(rows.data.length)} /><AdminMetric label="Contatos registrados" value={String(rows.data.reduce((sum, row) => sum + row.contacts, 0))} /><AdminMetric label="Promessas registradas" value={String(rows.data.reduce((sum, row) => sum + row.promises, 0))} /><AdminMetric label="Valor recuperado após promessa" value={formatCents(rows.data.reduce((sum, row) => sum + row.recovered_cents, 0))} /></AdminMetrics>
          <AdminTable label="Produtividade de cobrança por pessoa"><thead><tr><th>Pessoa</th><th>Contatos</th><th>Promessas</th><th>Parcelas recuperadas</th><th>Valor recebido</th></tr></thead><tbody>{rows.data.map((row) => <tr key={row.user_id}><td>{row.display_name}{!row.active && <small>Acesso desativado</small>}</td><td>{row.contacts}</td><td>{row.promises}</td><td>{row.recovered_installments}</td><td>{formatCents(row.recovered_cents)}</td></tr>)}</tbody></AdminTable>
        </>}
      </AdminPanel>
    </>}
  </AdminScreen>;
}
