"use client";

import { createContext, useActionState, useContext, useId, useState, type ReactNode } from "react";
import { unstable_rethrow } from "next/navigation";
import { recordCollectionContact } from "@/app/actions/operations";
import { addDays } from "@/lib/ui/dates";

const ContactSavedContext = createContext<(() => void) | null>(null);

/** A future promise removes its row from today's queue; keep its confirmation above the list. */
export function CollectionContactFeedback({ children }: { children: ReactNode }) {
  const [saved, setSaved] = useState(0);
  return <ContactSavedContext.Provider value={() => setSaved((count) => count + 1)}>
    {saved > 0 && <p key={saved} className="info-banner" role="status">Contato de cobrança registrado no histórico da venda. A fila foi atualizada.</p>}
    {children}
  </ContactSavedContext.Provider>;
}

export function CollectionContactFields({ saleId, installmentId, returnTo, today, channels, outcomes }: {
  saleId: string; installmentId?: string; returnTo: string; today: string;
  channels: Record<string, string>; outcomes: Record<string, string>;
}) {
  const id = useId();
  const notifySaved = useContext(ContactSavedContext);
  const [channel, setChannel] = useState("phone");
  const [outcome, setOutcome] = useState("no_answer");
  const [date, setDate] = useState("");
  const [note, setNote] = useState("");
  const [state, formAction, pending] = useActionState(
    async (_previous: { error?: string; success?: boolean }, formData: FormData) => {
      try {
        const result = await recordCollectionContact(formData);
        if (result.success) {
          notifySaved?.();
          setChannel("phone");
          setOutcome("no_answer");
          setDate("");
          setNote("");
        }
        return result;
      } catch (error) {
        unstable_rethrow(error);
        return { error: "Não conseguimos confirmar o registro. Confira a conexão e o histórico antes de tentar novamente." };
      }
    },
    {},
  );
  const needsDate = outcome === "promised" || outcome === "callback";

  return <form action={formAction} className="boleto-form" aria-busy={pending}>
    <input type="hidden" name="sale_id" value={saleId} />
    {installmentId && <input type="hidden" name="installment_id" value={installmentId} />}
    <input type="hidden" name="return_to" value={returnTo} />
    <label htmlFor={`channel-${id}`}>Canal<select id={`channel-${id}`} name="channel" value={channel} onChange={(event) => setChannel(event.target.value)} disabled={pending}>{Object.entries(channels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
    <label htmlFor={`outcome-${id}`}>Resultado<select id={`outcome-${id}`} name="outcome" value={outcome} onChange={(event) => setOutcome(event.target.value)} disabled={pending}>{Object.entries(outcomes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
    <label htmlFor={`date-${id}`}>{outcome === "callback" ? "Data do retorno" : "Data prometida"}{needsDate ? " (obrigatória)" : ""}<input id={`date-${id}`} name="promised_on" type="date" value={date} onChange={(event) => setDate(event.target.value)} min={today} max={addDays(today, 60)} required={needsDate} disabled={pending || !needsDate} aria-describedby={`date-help-${id}`} /><small id={`date-help-${id}`} className="form-microcopy">{needsDate ? "Escolha uma data entre hoje e 60 dias." : "Selecione “Prometeu pagar” ou “Pediu retorno” para informar a data."}</small></label>
    <label htmlFor={`note-${id}`}>Observação<input id={`note-${id}`} name="note" value={note} onChange={(event) => setNote(event.target.value)} disabled={pending} maxLength={1000} placeholder="O que foi combinado" /></label>
    {!pending && state.success && !notifySaved && <p className="info-banner" role="status">Contato de cobrança registrado no histórico da venda.</p>}
    {!pending && state.error && <p className="form-error" role="alert">{state.error} Os dados preenchidos foram mantidos.</p>}
    <button className="button-primary" type="submit" disabled={pending}>{pending ? "Salvando contato…" : state.error ? "Tentar salvar novamente" : "Salvar contato"}</button>
  </form>;
}
