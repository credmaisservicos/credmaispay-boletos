"use client";

import { useActionState, useState } from "react";
import { CheckCircle2, FileSignature, Tablet } from "lucide-react";
import { counterAcceptContract, type CounterAcceptState } from "@/app/actions/store-tools";
import { entryIssueMessage } from "@/lib/billing/entry-payment";

/**
 * Contract accepted at the store counter: the customer reads and accepts on the store's device.
 * Allowed only after the customer confirmed the verification code sent to their own phone/e-mail.
 */
export function CounterAccept({ saleId, body, sha256, verified }: { saleId: string; body: string; sha256: string; verified: boolean }) {
  const [state, action, pending] = useActionState<CounterAcceptState, FormData>(counterAcceptContract, {});
  const [open, setOpen] = useState(false);
  if (state.ok) return <section className="detail-card" id="aceite"><p className="info-banner" role="status"><CheckCircle2 size={14} className="mr-1 inline" /> Contrato aceito no balcão. O aceite ficou registrado com data, hora e aparelho. {entryIssueMessage(state.entryCharge)}</p></section>;

  return <section className="detail-card" id="aceite">
    <div className="form-panel-heading"><span className="form-step"><Tablet size={15} /></span><div><h2>Aceite no balcão</h2><p>O cliente lê e aceita o contrato aqui, no aparelho da loja.</p></div></div>
    {!verified ? <p className="status-explainer">Primeiro confirme o código do cliente no card de verificação (enviado ao celular ou e-mail dele). Depois o aceite no balcão fica disponível por 24 horas.</p>
      : !open ? <button className="button-primary w-full" type="button" onClick={() => setOpen(true)}><FileSignature size={14} /> Entregar o aparelho ao cliente</button>
      : <form action={action} className="decision-form counter-accept">
        <input type="hidden" name="sale_id" value={saleId} />
        <input type="hidden" name="sha256" value={sha256} />
        <div className="counter-contract" tabIndex={0} aria-label="Texto do contrato">{body}</div>
        <label className="cancel-confirm"><input type="checkbox" name="agree" value="yes" required /> Li e concordo com o contrato.</label>
        <div className="form-field"><label htmlFor={`counter-name-${saleId}`}>Nome completo do cliente</label><input id={`counter-name-${saleId}`} name="full_name" required autoComplete="off" placeholder="Digite como no documento" /></div>
        {state.message && <p className="form-error" role="alert">{state.message}</p>}
        <button className="button-primary" type="submit" disabled={pending}>{pending ? "Registrando…" : "Aceitar contrato"}</button>
      </form>}
  </section>;
}
