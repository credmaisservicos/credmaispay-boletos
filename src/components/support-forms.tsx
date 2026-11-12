"use client";

import { useActionState } from "react";
import { unstable_rethrow } from "next/navigation";
import { Send } from "lucide-react";
import { openSupportTicket, replySupportTicket } from "@/app/actions/operations";
import { supportFormValues, type SupportFormState } from "@/lib/support-form-state";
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

type TicketProps = { draftKey: string; operator: boolean; applicationId?: string; stores?: { id: string; name: string }[]; returnQuery: string };
export function SupportTicketForm(props: TicketProps) { return <TicketFields key={props.draftKey} {...props} />; }
function TicketFields({ operator, applicationId, stores, returnQuery }: TicketProps) {
  const [state, action, pending] = useSupportAction(openSupportTicket);
  return <form action={action} className="decision-form" key={JSON.stringify(state.values ?? {})}>
    <input type="hidden" name="return_query" value={returnQuery} />
    {applicationId && <input type="hidden" name="application_id" value={applicationId} />}
    {state.message && <p className="form-error" role="alert">{state.message}</p>}
    {operator && !applicationId && <div className="form-field"><label htmlFor="ticket-store">Loja</label><select id="ticket-store" name="store_id" required defaultValue={state.values?.store_id ?? ""}><option value="" disabled>Escolha a loja</option>{(stores ?? []).map(store => <option key={store.id} value={store.id}>{store.name}</option>)}</select></div>}
    <div className="form-field"><label htmlFor="ticket-subject">Assunto</label><input id="ticket-subject" name="subject" required minLength={3} maxLength={140} defaultValue={state.values?.subject ?? ""} /></div>
    <div className="form-field"><label htmlFor="ticket-body">Mensagem</label><textarea id="ticket-body" name="body" rows={5} required maxLength={4000} defaultValue={state.values?.body ?? ""} /></div>
    <button className="button-primary" type="submit" disabled={pending}><Send size={14} aria-hidden /> {pending ? "Abrindo…" : "Abrir chamado"}</button>
  </form>;
}

type ReplyProps = { draftKey: string; ticketId: string; closed: boolean; operator: boolean; replies: { id: string; title: string; body: string }[]; returnQuery: string; messagePage: number; replyVars?: ReplyVars };
export function SupportReplyForm(props: ReplyProps) { return <ReplyFields key={props.draftKey} {...props} />; }
function ReplyFields({ ticketId, closed, operator, replies, returnQuery, messagePage, replyVars }: ReplyProps) {
  const [state, action, pending] = useSupportAction(replySupportTicket);
  return <form action={action} className="decision-form border-t border-line p-4" id="responder" key={JSON.stringify(state.values ?? {})}>
    <input type="hidden" name="ticket_id" value={ticketId} /><input type="hidden" name="return_query" value={returnQuery} /><input type="hidden" name="mensagens" value={messagePage} />
    {state.message && <p className="form-error" role="alert">{state.message}</p>}
    <div className="form-field"><label htmlFor="reply-body">{closed ? "Responder (reabre o chamado)" : "Responder"}</label>{operator && <QuickReplies target="reply-body" replies={replies} vars={replyVars} />}<textarea id="reply-body" name="body" rows={4} required maxLength={4000} defaultValue={state.values?.body ?? ""} /></div>
    <div className="inline-actions"><button className="button-primary" type="submit" disabled={pending}><Send size={14} aria-hidden /> {pending ? "Enviando…" : "Enviar"}</button></div>
  </form>;
}
