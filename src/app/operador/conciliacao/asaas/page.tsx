import Link from "next/link";
import { retryAsaasWebhook } from "@/app/actions/reconciliation-resolution";
import { AdminAlert, AdminBadge, AdminEmpty, AdminHeading, AdminPanel, AdminPagination, AdminScreen, AdminTable } from "@/components/operator/admin-ui";
import { getBankConfig } from "@/lib/bank/asaas";
import { requireOperatorPermission } from "@/lib/operator/context";
import { formatDateTime } from "@/lib/ui/labels";
import { AdminRetryWebhook } from "./admin-retry-webhook";
import "./operator-asaas-review.css";

const PAGE_SIZE = 50;
const REASONS: Record<string, string> = {
  event_id_payload_mismatch: "Mesmo aviso recebido com dados diferentes",
  transfer_amount_mismatch: "Valor da transferência divergente",
  invalid_transfer_fee: "Tarifa da transferência inválida",
  payment_mismatch: "Dados do pagamento divergentes",
  invalid_provider_fee: "Tarifa do pagamento inválida",
  invalid_payment_date: "Data do pagamento inválida",
  payment_received_status_pending: "Recebimento pendente de confirmação no Asaas",
  pix_automatic_authorization_unmatched: "Autorização do Pix Automático sem vínculo confirmado",
};

export default async function AsaasNotices({ searchParams }: { searchParams: Promise<{ pagina?: string }> }) {
  const { client } = await requireOperatorPermission("finance");
  const { pagina } = await searchParams;
  const page = typeof pagina === "string" && /^\d{1,6}$/.test(pagina) ? Math.max(1, Number(pagina)) : 1;
  const first = (page - 1) * PAGE_SIZE;
  const { data, error, count } = await client.from("asaas_webhook_anomalies")
    .select("id,event_id,reason,created_at,retry_finished_at", { count: "exact" }).is("resolved_at", null)
    .order("created_at", { ascending: false }).order("id").range(first, first + PAGE_SIZE - 1);
  const environment = getBankConfig()?.environment;
  return <AdminScreen>
    <AdminHeading eyebrow="Financeiro · conciliação" title="Avisos do Asaas" description="Revise notificações com divergência e reprocese somente no ambiente de origem." actions={<Link className="a2-button is-secondary" href="/operador/conciliacao">Voltar à conciliação</Link>} />
    {error && <AdminAlert tone="danger">Não foi possível carregar os avisos. Atualize a página e tente novamente.</AdminAlert>}
    {error?.code === "PGRST103" && page > 1 && <AdminAlert tone="warning">Esta página deixou de existir porque a lista mudou. <Link href="/operador/conciliacao/asaas">Voltar à primeira página</Link></AdminAlert>}
    <AdminPanel title="Pendências de notificação" description={count === null ? "Abertas mais recentes primeiro." : `${count} aviso(s) aguardando revisão.`}>
      {!error && data?.length === 0 && <AdminEmpty title="Nenhum aviso nesta página" description="Avisos com divergências ainda não resolvidas aparecerão aqui." />}
      {!!data?.length && <AdminTable label="Avisos Asaas em revisão"><thead><tr><th scope="col">Divergência</th><th scope="col">Recebido em</th><th scope="col">Última tentativa</th><th scope="col">Ação</th></tr></thead><tbody>{data.map((item) => <tr key={item.id}>
        <td><strong>{REASONS[item.reason] ?? "Divergência no aviso"}</strong><br /><code className="a2-asaas-event-id">{item.event_id}</code></td>
        <td>{formatDateTime(item.created_at)}</td>
        <td>{item.retry_finished_at ? formatDateTime(item.retry_finished_at) : <AdminBadge>Ainda não reprocessado</AdminBadge>}</td>
        <td>{environment && item.event_id.startsWith(`${environment}:`) ? <AdminRetryWebhook id={item.id} action={retryAsaasWebhook} /> : <AdminBadge tone="warning">Ambiente indisponível</AdminBadge>}</td>
      </tr>)}</tbody></AdminTable>}
      {!error && count !== null && <AdminPagination page={page} count={count} pageSize={PAGE_SIZE} href={(next) => `/operador/conciliacao/asaas?pagina=${next}`} label="Páginas dos avisos do Asaas" />}
    </AdminPanel>
  </AdminScreen>;
}
