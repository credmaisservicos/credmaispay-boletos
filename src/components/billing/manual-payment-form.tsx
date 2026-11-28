"use client";
import { formatCents } from "@/lib/format";
import { PendingSubmit } from "@/components/pending-submit";

import { useId, useRef, useState } from "react";
import { CheckCircle2, X } from "lucide-react";
import { markEntryPaid, markInstallmentPaid } from "@/app/actions/payments";
import { MANUAL_PAYMENT_METHODS } from "@/lib/billing/manual-payment-methods";

/**
 * Operator-only manual write-off (baixa), opened in a modal: payment method, date, amount and proof.
 * The server action and the database re-check the operator role.
 */
export function ManualPaymentForm({ kind, id, returnTo, today, label = "Dar baixa manual", updatedCents, title }: {
  kind: "installment" | "entry";
  id: string;
  returnTo: string;
  today: string;
  label?: string;
  /** Installment amount updated to today (with fine and interest), shown as the suggested value. */
  updatedCents?: number;
  /** What is being written off, shown in the modal header (e.g. "Parcela 2/6 · Maria Souza"). */
  title?: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const [method, setMethod] = useState("");
  const [customAmount, setCustomAmount] = useState(false);
  return <>
    <button type="button" className="disclosure-button manual-payment-trigger" aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}>{label}</button>
    <dialog ref={dialog} className="record-actions-dialog manual-payment-dialog" aria-labelledby={heading} onClick={(event) => { if (event.target === event.currentTarget) dialog.current?.close(); }}>
      <div className="record-actions-surface">
        <header><div><h2 id={heading}>{label}</h2>{title && <p className="form-microcopy !m-0">{title}</p>}</div><button className="record-actions-close" type="button" aria-label="Fechar" onClick={() => dialog.current?.close()}><X size={20} aria-hidden="true" /></button></header>
        <form action={kind === "installment" ? markInstallmentPaid : markEntryPaid} className="manual-payment-form">
          <input type="hidden" name={kind === "installment" ? "installment_id" : "sale_id"} value={id} />
          <input type="hidden" name="return_to" value={returnTo} />
          <fieldset className="manual-payment-methods">
            <legend>Como o cliente pagou?</legend>
            {MANUAL_PAYMENT_METHODS.map((item) => <label key={item.key} className={method === item.key ? "is-active" : undefined}>
              <input type="radio" name="method" value={item.key} required checked={method === item.key} onChange={() => setMethod(item.key)} />
              <strong>{item.label}</strong><small>{item.hint}</small>
            </label>)}
          </fieldset>
          <div className="manual-payment-row">
            <label>Data do pagamento<input name="paid_on" type="date" max={today} defaultValue={today} required /></label>
            {kind === "installment" && <div className="manual-payment-amount">
              <span>Valor recebido</span>
              <label className="cancel-confirm"><input type="radio" name="amount_mode" checked={!customAmount} onChange={() => setCustomAmount(false)} /> {updatedCents ? `${formatCents(updatedCents)} (parcela + multa e juros até a data)` : "Valor da parcela + multa e juros até a data"}</label>
              <label className="cancel-confirm"><input type="radio" name="amount_mode" checked={customAmount} onChange={() => setCustomAmount(true)} /> Outro valor</label>
              {customAmount && <input name="received" inputMode="decimal" pattern="\d{1,9}([.,]\d{1,2})?" placeholder="Ex.: 350,00" required aria-label="Valor recebido em reais" />}
            </div>}
          </div>
          <label>Motivo da baixa manual<input name="reason" minLength={3} maxLength={110} required /></label>
          <label>Referência do comprovante<input name="evidence" minLength={3} maxLength={130} placeholder="Código da transação ou número do recibo" required /></label>
          <p className="form-microcopy !m-0">{kind === "installment" ? "Encargos ficam com a CredMaisPay; a antecipação da loja não muda. " : ""}A baixa cancela os lembretes pendentes e o boleto aberto no Asaas. Fica registrada na auditoria com a forma de pagamento.</p>
          <label className="cancel-confirm"><input type="checkbox" required /> Confirmo que o valor entrou na conta</label>
          <div className="inline-actions"><PendingSubmit className="button-primary"><CheckCircle2 size={14} aria-hidden="true" /> Confirmar pagamento</PendingSubmit><button className="button-secondary" type="button" onClick={() => dialog.current?.close()}>Cancelar</button></div>
        </form>
      </div>
    </dialog>
  </>;
}
