import { Handshake } from "lucide-react";
import { answerProposal } from "@/app/actions/wave2";
import { customerRpc } from "@/lib/customer/session";
import { PendingSubmit } from "@/components/pending-submit";
import { ConfirmAction } from "@/components/confirm-action";
import { dayLong, money } from "./format";
import { SensitiveText } from "./sensitive-text";

type Proposal = { id: string; protocol: string; product: string | null; entry_cents: number; installment_count: number; part_cents: number; total_cents: number; first_due_on: string; note: string | null; expires_at: string };

/** Agreement proposals sent by CredMaisPay, accepted or declined by the customer here. */
export async function Proposals({ token }: { token: string | null }) {
  if (!token) return null;
  const proposals = (await customerRpc<Proposal[]>("customer_agreement_proposals", { p_token: token })) ?? [];
  if (!proposals.length) return null;
  return <>{proposals.map((proposal) => <section key={proposal.id} id={`acordo-${proposal.id}`} className="capp-card capp-proposal scroll-mt-28">
    <div className="capp-card-head"><Handshake size={18} /><h2>Proposta de acordo</h2></div>
    <p className="capp-muted">Compra {proposal.protocol}{proposal.product ? ` · ${proposal.product}` : ""}. Válida até {dayLong(proposal.expires_at.slice(0, 10))}.</p>
    <div className="capp-grid">
      {Number(proposal.entry_cents) > 0 && <div><span>Entrada</span><strong className="sensitive-value">{money(proposal.entry_cents)}</strong></div>}
      <div><span>Parcelas</span><strong>{proposal.installment_count}x de <span className="sensitive-value">{money(proposal.part_cents)}</span></strong></div>
      <div><span>Total do acordo</span><strong className="sensitive-value">{money(proposal.total_cents)}</strong></div>
      <div><span>1º vencimento</span><strong>{dayLong(proposal.first_due_on)}</strong></div>
    </div>
    {proposal.note && <p className="capp-muted"><SensitiveText>{proposal.note}</SensitiveText></p>}
    <div className="capp-pay-actions">
      <form action={answerProposal}>
        <input type="hidden" name="id" value={proposal.id} />
        <input type="hidden" name="accept" value="true" />
        <PendingSubmit className="capp-button" pendingLabel="Enviando aceite…">Aceitar acordo</PendingSubmit>
      </form>
      <ConfirmAction action={answerProposal} hidden={{ id: proposal.id, accept: "false" }} label="Recusar acordo" warning="Esta oferta será encerrada e as condições atuais da compra continuam valendo." confirmLabel="Confirmo que quero recusar a proposta" />
    </div>
    <small className="capp-muted">Ao aceitar, a CredMaisPay confirma e os boletos do acordo aparecem aqui.</small>
  </section>)}</>;
}
