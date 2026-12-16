import Link from "next/link";
import { z } from "zod";
import { requireFreshMfa } from "@/lib/auth/step-up";
import { requireOperatorPermission } from "@/lib/operator/context";
import { isPreviewMode } from "@/lib/preview/client";
import { APPLICATION_STATUS_LABELS, formatDateTime } from "@/lib/ui/labels";
import { AdminAlert, AdminEmpty, AdminHeading, AdminMetric, AdminMetrics, AdminPanel, AdminScreen, AdminTable } from "@/components/operator/admin-ui";
import type { SettingsSearchParams } from "../../settings-page-heading";
import "./operator-closure-preview.css";

const path = "/operador/configuracoes/contratos-loja";
const counts = z.record(z.string(), z.number().int().nonnegative());
const closurePreviewSchema = z.object({
  store_name: z.string(), request: z.object({ location: z.string().min(1).nullable(), version: z.string().min(1), requested_at: z.iso.datetime({ offset: true }), reviewed_at: z.iso.datetime({ offset: true }) }).optional(),
  pre_applications: counts, applications: counts, sales: counts, advances: counts,
});
const groups = [
  { key: "pre_applications", title: "Pré-fichas", labels: { new: "Nova", opened: "Aberta", converted: "Convertida", discarded: "Descartada" } },
  { key: "applications", title: "Solicitações", labels: APPLICATION_STATUS_LABELS },
  { key: "sales", title: "Vendas", labels: { active: "Ativa", paid: "Quitada", cancelled: "Cancelada" } },
  { key: "advances", title: "Antecipações", labels: { awaiting_approval: "Aguardando aprovação", pending: "Aguardando envio", processing: "Em processamento", completed: "Paga", failed: "Falha no envio", cancelled: "Cancelada" } },
] as const;

function OperationCounts({ title, values, labels }: { title: string; values: Record<string, number>; labels: Record<string, string> }) {
  const rows = Object.entries(values);
  return <AdminPanel title={title}>{rows.length ? <AdminTable label={`Contagens atuais: ${title}`}><thead><tr><th>Situação</th><th>Registros</th></tr></thead><tbody>{rows.map(([status, total]) => <tr key={status}><td>{Object.hasOwn(labels, status) ? labels[status] : status}</td><td>{total.toLocaleString("pt-BR")}</td></tr>)}</tbody></AdminTable> : <AdminEmpty title="Nenhum registro nesta unidade" />}</AdminPanel>;
}

export default async function StoreTermsClosurePreview({ searchParams }: { searchParams: SettingsSearchParams }) {
  const { client } = await requireOperatorPermission("admin");
  const params = await searchParams;
  const publication = z.uuid().safeParse(params.versao);
  const store = z.uuid().safeParse(params.loja);
  const back = publication.success ? `${path}?versao=${publication.data}#pedidos-encerramento` : path;
  let snapshot: z.infer<typeof closurePreviewSchema> | null = null;
  if (publication.success && store.success && !await isPreviewMode()) {
    await requireFreshMfa(client, `${path}/encerramento?versao=${publication.data}&loja=${store.data}`);
    const { data, error } = await client.rpc("store_terms_closure_preview", { p_publication_id: publication.data, p_store_id: store.data });
    const validated = closurePreviewSchema.safeParse(data);
    if (!error && validated.success) snapshot = validated.data;
  }
  const request = snapshot?.request;
  const totalApplications = snapshot ? Object.values(snapshot.applications).reduce((sum, value) => sum + value, 0) : 0;
  const totalSales = snapshot ? Object.values(snapshot.sales).reduce((sum, value) => sum + value, 0) : 0;
  const totalAdvances = snapshot ? Object.values(snapshot.advances).reduce((sum, value) => sum + value, 0) : 0;

  return <AdminScreen>
    <AdminHeading eyebrow="Configurações · Contratos da loja" title="Prévia do encerramento" description={snapshot ? `${snapshot.store_name}${request?.location ? ` · ${request.location}` : ""}` : "Confira o pedido e as operações ainda existentes nesta unidade."} actions={<Link className="a2-button" href={back}>Voltar aos contratos</Link>} />
    {snapshot ? <>
      {request && <AdminPanel title="Pedido conferido" description="Versão e datas registradas no processo de encerramento."><AdminMetrics><AdminMetric label="Versão aceita" value={request.version} /><AdminMetric label="Pedido registrado" value={formatDateTime(request.requested_at)} /><AdminMetric label="Conferência registrada" value={formatDateTime(request.reviewed_at)} /></AdminMetrics></AdminPanel>}
      <AdminAlert tone="info">As contagens mostram a situação atual das operações. A apuração de valores pendentes é responsabilidade do Financeiro.</AdminAlert>
      <AdminMetrics><AdminMetric label="Solicitações" value={totalApplications} /><AdminMetric label="Vendas" value={totalSales} /><AdminMetric label="Antecipações" value={totalAdvances} /></AdminMetrics>
      <div className="a2-closure-grid">{groups.map((group) => <OperationCounts key={group.key} title={group.title} values={snapshot[group.key]} labels={group.labels} />)}</div>
    </> : <AdminPanel><AdminAlert tone="danger">Não foi possível consultar a prévia. Confira a versão e o pedido de encerramento; a consulta exige autenticação reforçada.</AdminAlert></AdminPanel>}
  </AdminScreen>;
}
