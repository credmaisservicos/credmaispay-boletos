import Link from "next/link";
import { ConfirmAction } from "@/components/confirm-action";
import { PendingSubmit } from "@/components/pending-submit";
import { ErrorNote } from "@/components/ui";
import { stepUpHref } from "@/lib/auth/step-up-target";
import { STORE_INTEGRATIONS_PATH } from "@/lib/store/api-keys";
import type { Database } from "@/lib/supabase/database.types";
import { formatDateTime } from "@/lib/ui/labels";
import { disableStoreWebhook, retryStoreWebhook } from "./actions";
import { WebhookInstallForm } from "./webhook-install-form";

type Endpoint = Database["public"]["Functions"]["list_store_webhooks"]["Returns"][number];
type Delivery = Database["public"]["Functions"]["list_store_webhook_deliveries"]["Returns"][number];
type Result<T> = { data: T[] | null; error: unknown };

const eventLabels: Record<string, string> = {
  "solicitacao.aprovada": "Solicitação aprovada",
  "solicitacao.recusada": "Solicitação recusada",
  "contrato.aceito": "Contrato aceito",
  "parcela.paga": "Parcela paga",
  "parcela.vencida": "Parcela vencida",
  "boleto.emitido": "Boleto emitido",
  "antecipacao.enviada": "Antecipação enviada",
};
const statusLabels: Record<string, string> = {
  pending: "Na fila", sending: "Enviando", delivered: "Entregue", failed: "Falhou",
  disabled: "Destino desativado", expired: "Prazo encerrado",
};
const deliveryErrors: Record<string, string> = {
  invalid_destination: "Destino indisponível", dns_failed: "Falha ao localizar o destino", invalid_secret: "Assinatura indisponível",
  timeout: "Tempo de resposta excedido", connection_failed: "Falha de conexão segura", response_too_large: "Resposta acima do limite",
  remote_rejected: "O destino recusou a entrega",
};
const settingsErrors: Record<string, string> = {
  unidade: "A unidade ativa mudou. Confira o painel antes de continuar.",
  unidade_bloqueada: "O reenvio exige uma unidade liberada.",
  indisponivel: "Webhooks estão indisponíveis neste ambiente.",
  confirmar: "Confira os dados e confirme a ação.",
  desativar: "Não foi possível desativar o webhook. Atualize a página e tente novamente.",
  reenviar: "Não foi possível colocar a entrega na fila. Confira a situação no histórico.",
};

export function WebhooksSection({ unitId, environment, hasFactor, confirmed, billingAvailable, endpoints, deliveries, notice, errorCode }: {
  unitId: string;
  environment: "live" | "test";
  hasFactor: boolean;
  confirmed: boolean;
  billingAvailable: boolean;
  endpoints: Result<Endpoint> | null;
  deliveries: Result<Delivery> | null;
  notice?: string;
  errorCode?: string;
}) {
  const active = endpoints?.data?.find(endpoint => endpoint.enabled);
  const settingsError = typeof errorCode === "string" && Object.hasOwn(settingsErrors, errorCode) ? settingsErrors[errorCode] : null;
  const history = deliveries?.data ?? [];
  return <section id="webhooks" className="settings-card" aria-labelledby="webhooks-title">
    <div>
      <h2 id="webhooks-title">Webhooks</h2>
      <p className="text-sm text-muted">Envie eventos desta unidade a um sistema externo. Ambiente {environment === "live" ? "Produção" : "Homologação"}.</p>
    </div>
    {settingsError && <ErrorNote>{settingsError}</ErrorNote>}
    {notice === "desativado" && <p role="status">Webhook desativado.</p>}
    {notice === "reenfileirado" && <p role="status">Entrega colocada na fila para reenvio.</p>}
    {endpoints?.error ? <ErrorNote retry>Não foi possível consultar o destino.</ErrorNote> : <>
      {active ? <dl className="grid gap-2">
        <div><dt className="font-semibold">Destino ativo</dt><dd><code className="break-all">{active.endpoint_url}</code></dd></div>
        <div><dt className="text-sm text-muted">Configurado em</dt><dd>{formatDateTime(active.created_at)}</dd></div>
      </dl> : <p>Nenhum destino ativo nesta unidade.</p>}
      {!hasFactor ? <p>Ative a verificação em duas etapas em <Link className="row-subtle-link" href="/loja/conta">Minha conta</Link> para gerenciar webhooks.</p>
        : !confirmed ? <div><Link className="button-primary" href={stepUpHref(STORE_INTEGRATIONS_PATH)}>Confirmar código para gerenciar webhooks</Link></div>
          : <>
            {billingAvailable ? <div><WebhookInstallForm key={unitId} unitId={unitId} replace={Boolean(active)} /></div>
              : <ErrorNote>A configuração e o reenvio exigem uma unidade liberada.</ErrorNote>}
            {active && <div><ConfirmAction action={disableStoreWebhook} hidden={{ unidade: unitId, registro: active.id }}
              label="Desativar webhook" warning="As entregas pendentes deste destino serão interrompidas."
              confirmationName="confirmar" confirmLabel="Confirmo a desativação do destino." /></div>}
          </>}
    </>}
    <details open={Boolean(deliveries?.error)}>
      <summary>Histórico de entregas</summary>
      {deliveries?.error ? <ErrorNote retry>Não foi possível consultar as entregas.</ErrorNote>
        : history.length === 0 ? <p className="text-sm text-muted">Nenhuma entrega registrada nesta unidade.</p>
          : <div className="overflow-x-auto">
            <table className="data-table store-cards" aria-label="Últimas entregas de webhook">
              <thead><tr><th scope="col">Evento</th><th scope="col">Situação</th><th scope="col">Tentativas</th><th scope="col">Último retorno</th><th scope="col">Ações</th></tr></thead>
              <tbody>{history.map(item => {
                const event = Object.hasOwn(eventLabels, item.event_type) ? eventLabels[item.event_type] : "Evento";
                const status = Object.hasOwn(statusLabels, item.status) ? statusLabels[item.status] : "Indisponível";
                const detail = item.last_error ? (Object.hasOwn(deliveryErrors, item.last_error) ? deliveryErrors[item.last_error] : "Falha na entrega") : null;
                return <tr key={item.delivery_id}>
                  <td data-label="Evento"><strong>{event}</strong><br /><small>{formatDateTime(item.created_at)}</small></td>
                  <td data-label="Situação">{status}{item.status === "pending" && item.next_attempt_at && <><br /><small>Próxima tentativa {formatDateTime(item.next_attempt_at)}</small></>}</td>
                  <td data-label="Tentativas">{item.attempt}</td>
                  <td data-label="Último retorno">{item.last_status ? `HTTP ${item.last_status}` : detail ?? "—"}
                    {item.last_status && detail && <><br /><small>{detail}</small></>}</td>
                  <td data-label="Ações">{confirmed && billingAvailable && item.can_retry ? <form action={retryStoreWebhook}>
                    <input type="hidden" name="unidade" value={unitId} /><input type="hidden" name="registro" value={item.delivery_id} />
                    <PendingSubmit className="button-secondary" pendingLabel="Reenfileirando…" aria-label={`Reenviar ${event}`}>Reenviar</PendingSubmit>
                  </form> : "—"}</td>
                </tr>;
              })}</tbody>
            </table>
          </div>}
    </details>
  </section>;
}
