"use client";

import { useActionState, useEffect } from "react";
import { unstable_rethrow } from "next/navigation";
import { Send } from "lucide-react";
import { markSupportRead, openPayoutDispute, openSupportTicket, replySupportTicket } from "@/app/actions/operations";
import { SUPPORT_CATEGORIES, supportFormValues, type SupportCategory, type SupportFormState } from "@/lib/support-form-state";
import { QuickReplies, type ReplyVars } from "@/components/operator/quick-replies";

function useSupportAction(action: (previous: SupportFormState, data: FormData) => Promise<SupportFormState>) {
  return useActionState<SupportFormState, FormData>(async (previous, data) => {
    try { return await action(previous, data); }
    catch (error) {
      unstable_rethrow(error);
      return { message: "A conexão falhou. Confira o chamado antes de tentar novamente. Seus campos foram mantidos.", values: supportFormValues(data) };
    }
  }, {});
}

type TicketProps = {
  draftKey: string; operator: boolean; returnQuery: string;
  link?: { name: "application_id" | "payout_id" | "fee_id"; id: string };
  stores?: { id: string; name: string }[]; selectedStore?: string;
  category?: SupportCategory; initialValues?: { subject: string; body: string };
  payoutDispute?: boolean;
};
export function SupportTicketForm(props: TicketProps) { return <TicketFields key={props.draftKey} {...props} />; }

function TicketFields({ operator, link, stores, selectedStore, category, returnQuery, initialValues, payoutDispute }: TicketProps) {
  const [state, action, pending] = useSupportAction(payoutDispute ? openPayoutDispute : openSupportTicket);
  return <form action={action} className="decision-form support-ticket-form" key={JSON.stringify(state.values ?? {})}>
    <input type="hidden" name="return_query" value={returnQuery} />
    {link && <input type="hidden" name={link.name} value={link.id} />}
    {state.message && <p className="form-error" role="alert">{state.message}</p>}
    {operator && link?.name !== "application_id" && <label>Loja ou filial<select name="store_id" required defaultValue={state.values?.store_id || selectedStore || ""}>
      <option value="" disabled>Escolha a unidade</option>
      {(stores ?? []).map(store => <option key={store.id} value={store.id}>{store.name}</option>)}
    </select></label>}
    {payoutDispute ? <label>Valor esperado em R$<input name="expected_value" inputMode="decimal" required maxLength={16} placeholder="0,00" defaultValue={state.values?.expected_value ?? ""} /></label> : <>
      <label>Categoria<select name="category" defaultValue={state.values?.category || category || "outro"}>
        {Object.entries(SUPPORT_CATEGORIES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select></label>
      <label>Assunto<input name="subject" required minLength={3} maxLength={140} defaultValue={state.values?.subject ?? initialValues?.subject ?? ""} /></label>
    </>}
    <label>{payoutDispute ? "Motivo da contestação" : operator ? "Mensagem" : "O que aconteceu?"}<textarea name="body" rows={4} required minLength={payoutDispute ? 5 : undefined} maxLength={4000} defaultValue={state.values?.body ?? initialValues?.body ?? ""} /></label>
    <details className="support-tools"><summary>Anexar arquivo</summary>
      <label>Arquivo inicial<input type="file" name="file" accept="application/pdf,image/png,image/jpeg" /></label>
      <p className="form-microcopy">PDF, JPG ou PNG, até 5 MB. Na conversa, o limite é de 10 MB.</p>
    </details>
    <button className="button-primary" type="submit" disabled={pending}><Send size={14} aria-hidden /> {pending ? "Abrindo…" : payoutDispute ? "Enviar contestação" : "Abrir chamado"}</button>
  </form>;
}

export function SupportConversationView({ ticketId, through, latestAt }: { ticketId: string; through: string | null; latestAt: string | null }) {
  useEffect(() => {
    const messages = document.getElementById("support-message-history");
    if (messages) messages.scrollTop = latestAt ? messages.scrollHeight : 0;
    if (!through) return;

    const mark = () => { if (document.visibilityState === "visible") void markSupportRead(ticketId, through).catch(() => undefined); };
    mark();
    document.addEventListener("visibilitychange", mark);
    return () => document.removeEventListener("visibilitychange", mark);
  }, [ticketId, through, latestAt]);
  return null;
}

/** draftKey is user, unit and ticket (never the message page): paging the conversation keeps the unsent reply; another ticket or unit starts empty. */
type ReplyProps = { draftKey: string; ticketId: string; closed: boolean; operator: boolean; replies: { id: string; title: string; body: string }[]; returnQuery: string; messagePage: number; replyVars?: ReplyVars };
export function SupportReplyForm(props: ReplyProps) { return <ReplyFields key={props.draftKey} {...props} />; }
function ReplyFields({ ticketId, closed, operator, replies, returnQuery, messagePage, replyVars }: ReplyProps) {
  const [state, action, pending] = useSupportAction(replySupportTicket);
  return <form action={action} className="decision-form support-reply" id="responder" key={JSON.stringify(state.values ?? {})}>
    <input type="hidden" name="ticket_id" value={ticketId} /><input type="hidden" name="return_query" value={returnQuery} /><input type="hidden" name="mensagens" value={messagePage} />
    {state.message && <p className="form-error" role="alert">{state.message}</p>}
    <div className="form-field"><label htmlFor="reply-body">{closed ? "Responder (reabre o chamado)" : "Responder"}</label>{operator && <QuickReplies target="reply-body" replies={replies} vars={replyVars} />}<textarea id="reply-body" name="body" rows={4} required maxLength={4000} defaultValue={state.values?.body ?? ""} /></div>
    {operator && <label className="support-check"><input type="checkbox" name="solicitar_resposta" value="1" defaultChecked={state.values?.solicitar_resposta === "1"} /> Indicar que a loja precisa responder</label>}
    <div className="inline-actions"><button className="button-primary" type="submit" disabled={pending}><Send size={14} aria-hidden /> {pending ? "Enviando…" : closed ? "Enviar e reabrir" : "Enviar resposta"}</button></div>
  </form>;
}
