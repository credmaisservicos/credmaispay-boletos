import { EmptyState } from "@/components/ui/empty-state";
import { TableScroll } from "@/components/ui/data-table";
import Link from "next/link";
import { retryAsaasWebhook } from "@/app/actions/reconciliation-resolution";
import { FinancialForm } from "@/components/billing/financial-form";
import { ListPagination } from "@/components/list-pagination";
import { ErrorNote } from "@/components/ui";
import { getBankConfig } from "@/lib/bank/asaas";
import { requireOperatorPermission } from "@/lib/operator/context";
import { formatDateTime } from "@/lib/ui/labels";
import "../conciliacao.css";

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
  return <div className="page-content ob-page cc-page">
    <header className="ob-hello"><h1>Avisos do Asaas</h1><Link className="ob-btn" href="/operador/conciliacao">Voltar à conciliação</Link></header>
    <section className="ob-card" aria-labelledby="asaas-review-title">
      <div className="ob-head"><div><h2 id="asaas-review-title">Avisos em revisão</h2><p>O reprocessamento consulta o Asaas e aplica as mesmas verificações da notificação original.</p></div></div>
      {error && <ErrorNote retry>Não foi possível carregar os avisos. Atualize a página.</ErrorNote>}
      {error?.code === "PGRST103" && page > 1 && <Link className="ob-btn" href="/operador/conciliacao/asaas">Voltar à primeira página</Link>}
      {!error && data?.length === 0 && <EmptyState>Nenhum aviso nesta página.</EmptyState>}
      {!!data?.length && <TableScroll label="Avisos Asaas em revisão" className="cc-scroll"><table className="cc-table">
        <thead><tr><th scope="col">Aviso</th><th scope="col">Recebido em</th><th scope="col">Última tentativa</th><th scope="col">Ação</th></tr></thead>
        <tbody>{data.map((item) => <tr key={item.id}>
          <td><strong>{REASONS[item.reason] ?? "Divergência no aviso"}</strong><small><code>{item.event_id}</code></small></td>
          <td>{formatDateTime(item.created_at)}</td>
          <td>{item.retry_finished_at ? formatDateTime(item.retry_finished_at) : "—"}</td>
          <td>{environment && item.event_id.startsWith(`${environment}:`)
            ? <FinancialForm action={retryAsaasWebhook} hidden={{ id: item.id }} label="Reprocessar" warning="O Asaas será consultado outra vez. Se os dados coincidirem, o sistema registra o resultado." confirmLabel="Confirmo a consulta deste aviso" />
            : "Ambiente indisponível"}</td>
        </tr>)}</tbody>
      </table></TableScroll>}
      {!error && count !== null && <ListPagination page={page} count={count} pageSize={PAGE_SIZE} href={(next) => `/operador/conciliacao/asaas?pagina=${next}`} label="Páginas dos avisos do Asaas" />}
    </section>
  </div>;
}
