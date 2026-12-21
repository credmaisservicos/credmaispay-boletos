"use client";

import { createContext, useActionState, useContext, useId, useState, type ReactNode } from "react";
import { unstable_rethrow } from "next/navigation";
import { recordCollectionContact } from "@/app/actions/operations";
import { markInstallmentPaid } from "@/app/actions/payments";
import { MANUAL_PAYMENT_METHODS } from "@/lib/billing/manual-payment-methods";
import { addDays } from "@/lib/ui/dates";
import { formatCents } from "@/lib/format";
import { AdminSubmit } from "@/components/operator/admin-form-controls";

const SavedContext = createContext<(() => void) | null>(null);

export function OperatorCollectionFeedback({ children }: { children: ReactNode }) {
  const [saved, setSaved] = useState(0);
  return <SavedContext.Provider value={() => setSaved((value) => value + 1)}>{saved > 0 && <p className="a2-alert is-success" role="status">Contato registrado. A fila foi atualizada.</p>}{children}</SavedContext.Provider>;
}

export function OperatorCollectionContact({ saleId, installmentId, returnTo, today, channels, outcomes, summaryLabel }: {
  saleId: string; installmentId?: string; returnTo: string; today: string; channels: Record<string, string>; outcomes: Record<string, string>; summaryLabel?: string;
}) {
  const id = useId();
  const notify = useContext(SavedContext);
  const [channel, setChannel] = useState("phone");
  const [outcome, setOutcome] = useState("no_answer");
  const [date, setDate] = useState("");
  const [note, setNote] = useState("");
  const [state, action, pending] = useActionState(async (_previous: { error?: string; success?: boolean }, formData: FormData) => {
    try {
      const result = await recordCollectionContact(formData);
      if (result.success) { notify?.(); setChannel("phone"); setOutcome("no_answer"); setDate(""); setNote(""); }
      return result;
    } catch (error) {
      unstable_rethrow(error);
      return { error: "Não foi possível confirmar o registro. Confira o histórico antes de tentar novamente." };
    }
  }, {});
  const needsDate = outcome === "promised" || outcome === "callback";
  return <details className="a2-collection-contact"><summary className="btn btn-sm">{summaryLabel ?? "Registrar contato"}</summary><form action={action} aria-busy={pending}>
    <input type="hidden" name="sale_id" value={saleId} />{installmentId && <input type="hidden" name="installment_id" value={installmentId} />}<input type="hidden" name="return_to" value={returnTo} />
    <label className="a2-field"><span>Canal</span><select name="channel" value={channel} onChange={(event) => setChannel(event.target.value)} disabled={pending}>{Object.entries(channels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
    <label className="a2-field"><span>Resultado</span><select name="outcome" value={outcome} onChange={(event) => setOutcome(event.target.value)} disabled={pending}>{Object.entries(outcomes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
    <label className="a2-field"><span>{outcome === "callback" ? "Data do retorno" : "Data prometida"}{needsDate ? " · obrigatória" : ""}</span><input id={`contact-date-${id}`} name="promised_on" type="date" value={date} onChange={(event) => setDate(event.target.value)} min={today} max={addDays(today, 60)} required={needsDate} disabled={pending || !needsDate} /></label>
    <label className="a2-field"><span>Observação</span><input name="note" value={note} onChange={(event) => setNote(event.target.value)} disabled={pending} maxLength={1000} placeholder="O que foi combinado" /></label>
    {state.error && <p className="a2-alert is-danger" role="alert">{state.error} Os dados preenchidos foram mantidos.</p>}
    <AdminSubmit className="is-primary" pendingLabel="Salvando contato…">Salvar contato</AdminSubmit>
  </form></details>;
}

export function OperatorManualPayment({ id, returnTo, today, updatedCents, summaryLabel }: { id: string; returnTo: string; today: string; updatedCents: number; summaryLabel?: string }) {
  const [method, setMethod] = useState("");
  const [customAmount, setCustomAmount] = useState(false);
  return <details className="a2-manual-payment"><summary className="btn btn-sm btn-soft-green">{summaryLabel ?? "Dar baixa manual"}</summary><form action={markInstallmentPaid}>
    <input type="hidden" name="installment_id" value={id} /><input type="hidden" name="return_to" value={returnTo} />
    <fieldset><legend>Como o cliente pagou?</legend><div className="a2-payment-methods">{MANUAL_PAYMENT_METHODS.map((item) => <label key={item.key} className={method === item.key ? "is-selected" : undefined}><input type="radio" name="method" value={item.key} required checked={method === item.key} onChange={() => setMethod(item.key)} /><strong>{item.label}</strong><small>{item.hint}</small></label>)}</div></fieldset>
    <label className="a2-field"><span>Data do pagamento</span><input name="paid_on" type="date" max={today} defaultValue={today} required /></label>
    <fieldset><legend>Valor recebido</legend><label><input type="radio" name="amount_mode" checked={!customAmount} onChange={() => setCustomAmount(false)} /> {formatCents(updatedCents)} (parcela e encargos até hoje)</label><label><input type="radio" name="amount_mode" checked={customAmount} onChange={() => setCustomAmount(true)} /> Outro valor</label>{customAmount && <input name="received" inputMode="decimal" pattern="\d{1,9}([.,]\d{1,2})?" placeholder="Ex.: 350,00" required aria-label="Valor recebido em reais" />}</fieldset>
    <label className="a2-field"><span>Motivo da baixa manual</span><input name="reason" minLength={3} maxLength={110} required /></label><label className="a2-field"><span>Referência do comprovante</span><input name="evidence" minLength={3} maxLength={130} placeholder="Código da transação ou número do recibo" required /></label>
    <p className="a2-helptext">A baixa cancela lembretes e boleto aberto no Asaas. Encargos ficam com a CredCompras; a antecipação da loja não muda.</p>
    <label className="a2-collection-confirm"><input type="checkbox" required /> Confirmo que o valor entrou na conta</label><AdminSubmit className="is-primary" pendingLabel="Registrando pagamento…">Confirmar baixa</AdminSubmit>
  </form></details>;
}
