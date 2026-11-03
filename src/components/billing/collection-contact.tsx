import { PhoneCall } from "lucide-react";
import { recordCollectionContact } from "@/app/actions/operations";
import { closeCollectionPromise } from "@/app/actions/operator-edits";
import { ConfirmAction } from "@/components/confirm-action";
import { addDays } from "@/lib/ui/dates";
import { formatDateTime, formatDay } from "@/lib/ui/labels";

export const CONTACT_CHANNELS: Record<string, string> = {
  phone: "Ligação", whatsapp: "WhatsApp", email: "E-mail", sms: "SMS", in_person: "Presencial", other: "Outro",
};
export const CONTACT_OUTCOMES: Record<string, string> = {
  no_answer: "Não atendeu", promised: "Prometeu pagar", callback: "Pediu retorno", refused: "Recusou pagar",
  wrong_contact: "Contato errado", paid_reported: "Diz que já pagou", other: "Outro",
};

export type CollectionContact = {
  id: string; sale_id: string; installment_id: string | null; channel: string; outcome: string;
  promised_on: string | null; note: string | null; created_at: string;
  /** open (default), kept or cancelled: closed promises no longer raise the broken-promise alert. */
  promise_status?: string;
};
export const PROMISE_STATUS: Record<string, string> = { kept: "cumprida", cancelled: "cancelada" };
/** A promise or callback date still waiting (not marked kept or cancelled). */
export const isOpenPromise = (contact: CollectionContact) => Boolean(contact.promised_on) && (contact.promise_status ?? "open") === "open";

/** "Prometeu pagar em 10/12" or "Não atendeu", for the queue column. */
export function contactSummary(contact: CollectionContact) {
  const base = CONTACT_OUTCOMES[contact.outcome] ?? contact.outcome;
  const closed = PROMISE_STATUS[contact.promise_status ?? ""];
  return contact.promised_on ? `${base} em ${formatDay(contact.promised_on)}${closed ? ` (${closed})` : ""}` : base;
}

/** Finance marks an open promise as kept or cancels it (the database re-checks the role). */
export function PromiseActions({ contact, returnTo }: { contact: CollectionContact; returnTo: string }) {
  if (!isOpenPromise(contact)) return null;
  return <div className="inline-actions">
    <ConfirmAction action={closeCollectionPromise} hidden={{ contact_id: contact.id, status: "kept", return_to: returnTo }} label="Promessa cumprida" warning="A promessa sai da agenda e não gera mais alerta de promessa quebrada." confirmLabel="Confirmo que a promessa foi cumprida">
      <label>Observação (opcional)<input name="reason" maxLength={300} /></label>
    </ConfirmAction>
    <ConfirmAction action={closeCollectionPromise} hidden={{ contact_id: contact.id, status: "cancelled", return_to: returnTo }} label="Cancelar promessa" warning="A promessa sai da agenda e não gera mais alerta. O contato continua no histórico." confirmLabel="Confirmo o cancelamento da promessa">
      <label>Motivo (obrigatório)<input name="reason" required minLength={3} maxLength={300} /></label>
    </ConfirmAction>
  </div>;
}

/** Finance/admin records a manual collection contact (the database re-checks the role). */
export function CollectionContactForm({ saleId, installmentId, returnTo, today, compact = false }: {
  saleId: string; installmentId?: string; returnTo: string; today: string; compact?: boolean;
}) {
  const id = `${saleId.slice(0, 8)}-${installmentId?.slice(0, 8) ?? "sale"}`;
  return <details className="boleto-details">
    <summary className="cursor-pointer font-semibold text-brand">{compact ? "Registrar contato" : <><PhoneCall size={13} className="mr-1 inline" />Registrar contato de cobrança</>}</summary>
    <form action={recordCollectionContact} className="boleto-form">
      <input type="hidden" name="sale_id" value={saleId} />
      {installmentId && <input type="hidden" name="installment_id" value={installmentId} />}
      <input type="hidden" name="return_to" value={returnTo} />
      <label htmlFor={`channel-${id}`}>Canal<select id={`channel-${id}`} name="channel" defaultValue="phone">{Object.entries(CONTACT_CHANNELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
      <label htmlFor={`outcome-${id}`}>Resultado<select id={`outcome-${id}`} name="outcome" defaultValue="no_answer">{Object.entries(CONTACT_OUTCOMES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
      <label htmlFor={`date-${id}`}>Data prometida ou do retorno<input id={`date-${id}`} name="promised_on" type="date" min={today} max={addDays(today, 60)} /><small className="form-microcopy">Obrigatória em “Prometeu pagar” e “Pediu retorno”; deixe em branco nos demais.</small></label>
      <label htmlFor={`note-${id}`}>Observação<input id={`note-${id}`} name="note" maxLength={1000} placeholder="O que foi combinado" /></label>
      <button className="button-primary !min-h-9" type="submit">Salvar contato</button>
    </form>
  </details>;
}

/** Contact history of a sale (operator only; RLS hides it from stores). */
export function CollectionHistory({ contacts, canManage = false, returnTo = "" }: { contacts: CollectionContact[]; canManage?: boolean; returnTo?: string }) {
  if (!contacts.length) return <p className="text-xs text-muted">Nenhum contato registrado.</p>;
  return <ol className="timeline">{contacts.map((contact) => <li key={contact.id}>
    <strong>{CONTACT_CHANNELS[contact.channel] ?? contact.channel} · {contactSummary(contact)}</strong>
    {contact.note && <span>{contact.note}</span>}
    <small>{formatDateTime(contact.created_at)}</small>
    {canManage && <PromiseActions contact={contact} returnTo={returnTo} />}
  </li>)}</ol>;
}
