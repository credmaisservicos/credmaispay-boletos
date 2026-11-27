import { PendingSubmit } from "@/components/pending-submit";
import { portalCustomerTransferSchema, TRANSFER_CONSENT_VERSION, TRANSFER_STATES } from "@/lib/store/customer-network-transfer";
import { dayLong, localDay } from "../format";
import { respondToCustomerTransfer } from "./actions";

const feedback: Record<string, string> = {
  consented: "Autorização registrada. A loja ainda precisa concluir a transferência.",
  declined: "Pedido recusado. Você pode continuar comprando e acompanhando suas compras na unidade de origem.",
  invalid: "Confira a autorização antes de enviar.",
  unavailable: "Este pedido já foi decidido ou as unidades mudaram. Confira a situação atual.",
  error: "Não foi possível registrar sua resposta. Tente novamente.",
};

export function CustomerTransferConsents({ data, outcome }: { data: unknown; outcome?: string }) {
  const transfers = portalCustomerTransferSchema.safeParse(data);
  const message = outcome && Object.hasOwn(feedback, outcome) ? feedback[outcome] : null;
  const positive = outcome === "consented" || outcome === "declined";
  return <section className="capp-card" id="transferencias" aria-labelledby="customer-transfers-title">
    <div className="capp-card-head"><h3 id="customer-transfers-title" className="flex-1 text-[length:var(--c-text-lg)] font-bold leading-tight">Transferências entre filiais</h3></div>
    {message && <p className={`capp-toast ${positive ? "is-good" : "is-bad"}`} role={positive ? "status" : "alert"}>{message}</p>}
    {!transfers.success ? <p className="capp-muted" role="status">Não foi possível consultar os pedidos. Atualize a página para tentar novamente.</p>
      : transfers.data.length === 0 ? <p className="capp-muted">Nenhum pedido de transferência.</p>
      : <ul className="grid gap-4">{transfers.data.map(transfer => <li key={transfer.id} className="grid gap-2">
        <div><strong>{transfer.source_name} → {transfer.destination_name}</strong><p className="capp-muted">{TRANSFER_STATES[transfer.status]} · pedido de {dayLong(localDay(transfer.requested_at))}</p></div>
        {transfer.status === "awaiting_consent" && transfer.available && <form action={respondToCustomerTransfer} className="capp-form">
          <input type="hidden" name="transfer" value={transfer.id} /><input type="hidden" name="decision" value="accept" />
          <input type="hidden" name="version" value={TRANSFER_CONSENT_VERSION} />
          <label className="flex items-start gap-2"><input type="checkbox" name="agree" value="yes" required />
            <span>Autorizo {transfer.source_name} a compartilhar meu nome, CPF, telefone e e-mail com {transfer.destination_name} para manter meu cadastro de atendimento.</span>
          </label>
          <p className="capp-muted">Compras, contratos e cobranças continuam na unidade onde foram feitos.</p>
          <PendingSubmit className="capp-button is-primary">Autorizar transferência</PendingSubmit>
        </form>}
        {transfer.status === "awaiting_consent" && !transfer.available && <p className="capp-muted">O pedido está indisponível. Se precisar, fale com a unidade de origem.</p>}
        {(transfer.status === "awaiting_consent" || transfer.status === "consented") && <form action={respondToCustomerTransfer}>
          <input type="hidden" name="transfer" value={transfer.id} /><input type="hidden" name="decision" value="decline" />
          <input type="hidden" name="version" value={TRANSFER_CONSENT_VERSION} />
          <PendingSubmit className="capp-button is-secondary">{transfer.status === "consented" ? "Retirar autorização" : "Recusar pedido"}</PendingSubmit>
        </form>}
      </li>)}</ul>}
  </section>;
}
