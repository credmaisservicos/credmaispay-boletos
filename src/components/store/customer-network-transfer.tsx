import { changeStoreCustomerTransfer } from "@/app/actions/customer-network-transfer";
import { ConfirmAction } from "@/components/confirm-action";
import { PendingSubmit } from "@/components/pending-submit";
import { ErrorNote } from "@/components/ui";
import { isPreviewMode } from "@/lib/preview/client";
import { loadStoreNetworkAdmin, type requireStoreCan } from "@/lib/store/context";
import { storeCustomerTransferSchema, TRANSFER_STATES } from "@/lib/store/customer-network-transfer";
import { formatDateTime } from "@/lib/ui/labels";

const messages: Record<string, string> = {
  requested: "Pedido disponível na conta do cliente.", completed: "Cadastro transferido. As compras e os contratos continuam na unidade de origem.",
  cancelled: "Pedido cancelado.", pending: "Já existe um pedido em andamento para este cliente.",
  requires_consent: "Aguarde a autorização do cliente antes de transferir.",
  duplicate: "Já existe um cadastro na filial de destino. Revise com a CredMaisPay antes de concluir.",
  unavailable: "Confira se o cadastro e as duas filiais continuam ativos e disponíveis.",
  denied: "A unidade ou a autorização mudou. Confira o acesso antes de tentar novamente.",
  invalid: "Escolha uma filial da rede.", error: "Não foi possível concluir. Atualize a página e tente novamente.",
};

export async function StoreCustomerNetworkTransfer({ client, customerId, outcome }: {
  client: Awaited<ReturnType<typeof requireStoreCan>>["client"]; customerId: string; outcome?: string;
}) {
  if (await isPreviewMode()) return null;
  if (!outcome && !await loadStoreNetworkAdmin()) return null;
  const { data, error } = await client.rpc("store_customer_transfer_options", { p_customer_id: customerId });
  const parsed = storeCustomerTransferSchema.safeParse(data);
  const message = outcome && Object.hasOwn(messages, outcome) ? messages[outcome] : null;
  if (!error && data === null && !message) return null;
  if (error || (!parsed.success && !message)) return <ErrorNote retry>Não foi possível consultar a transferência entre filiais.</ErrorNote>;
  const view = parsed.success ? parsed.data : null;
  const latest = view?.latest;
  const open = latest?.status === "awaiting_consent" || latest?.status === "consented";
  const positive = outcome === "requested" || outcome === "completed" || outcome === "cancelled";
  if (!message && !latest && !view?.branches.length) return null;
  return <section className="ob-card" id="transferencia" aria-labelledby="transferencia-titulo">
    <h2 id="transferencia-titulo">Transferir cadastro para outra filial</h2>
    {message && <p className={positive ? "info-banner" : "form-error"} role={positive ? "status" : "alert"}>{message}</p>}
    {latest && <p><strong>{TRANSFER_STATES[latest.status]}</strong> · {latest.destination_name} · pedido de {formatDateTime(latest.requested_at)}.</p>}
    {latest?.status === "awaiting_consent" && latest.available && <p>Oriente o cliente a entrar em Segurança e privacidade no App do Cliente e abrir Transferências entre filiais.</p>}
    {latest?.status === "consented" && latest.consented_at && <p>Autorização registrada em {formatDateTime(latest.consented_at)}.</p>}
    {open && latest && <>
      {latest.duplicate && outcome !== "duplicate" && <ErrorNote>Já existe um cadastro na filial de destino. Revise com a CredMaisPay antes de concluir.</ErrorNote>}
      {!latest.available && <ErrorNote>A filial de destino está indisponível para este pedido.</ErrorNote>}
      <div className="inline-actions">
        {latest.status === "consented" && latest.available && view?.source_available && !latest.duplicate && <ConfirmAction
          action={changeStoreCustomerTransfer} hidden={{ customer: customerId, transfer: latest.id, action: "complete" }}
          label="Concluir transferência" warning={`O cadastro de atendimento será criado em ${latest.destination_name} e arquivado nesta unidade. As compras e os contratos ficam aqui.`}
          confirmLabel="Confirmo a transferência do cadastro" />}
        <form action={changeStoreCustomerTransfer}>
          <input type="hidden" name="customer" value={customerId} /><input type="hidden" name="transfer" value={latest.id} />
          <input type="hidden" name="action" value="cancel" /><PendingSubmit className="button-secondary">Cancelar pedido</PendingSubmit>
        </form>
      </div>
    </>}
    {!open && view?.source_available && view.branches.length > 0 && <form action={changeStoreCustomerTransfer} className="decision-form">
      <p>Com autorização do cliente, a filial recebe nome, CPF, telefone e e-mail para atendimento. As compras e os contratos permanecem na unidade de origem.</p>
      <input type="hidden" name="customer" value={customerId} /><input type="hidden" name="action" value="request" />
      <label className="store-filter-field">Filial de destino<select name="destination" required defaultValue="">
        <option value="" disabled>Escolha uma filial</option>
        {view.branches.map(branch => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
      </select></label>
      <PendingSubmit className="button-secondary">Pedir autorização ao cliente</PendingSubmit>
    </form>}
  </section>;
}
