import { CheckCircle2 } from "lucide-react";
import { markEntryPaid, markInstallmentPaid } from "@/app/actions/payments";

/**
 * Operator-only manual write-off (baixa). Rendered inside a <details> so it never takes the screen;
 * the server action and the database re-check the operator role.
 */
export function ManualPaymentForm({ kind, id, returnTo, today, label = "Dar baixa manual", updatedCents }: {
  kind: "installment" | "entry";
  id: string;
  returnTo: string;
  today: string;
  label?: string;
  /** Installment amount updated to today (with fine and interest), shown as the suggested value. */
  updatedCents?: number;
}) {
  return <details className="boleto-details">
    <summary className="cursor-pointer font-semibold text-brand disclosure-button">{label}</summary>
    <form action={kind === "installment" ? markInstallmentPaid : markEntryPaid} className="boleto-form">
      <input type="hidden" name={kind === "installment" ? "installment_id" : "sale_id"} value={id} />
      <input type="hidden" name="return_to" value={returnTo} />
      <label>Data do pagamento<input name="paid_on" type="date" max={today} defaultValue={today} required /></label>
      {kind === "installment" && <label>Valor recebido (R$, opcional)<input name="received" inputMode="decimal" pattern="\d{1,9}([.,]\d{1,2})?" placeholder={updatedCents ? (updatedCents / 100).toFixed(2).replace(".", ",") : "valor da parcela"} /><small className="form-microcopy">Em branco: valor da parcela + multa e juros até a data do pagamento. Encargos ficam com a CredMaisPay; a antecipação da loja não muda.</small></label>}
      <label>Observação (comprovante, forma de pagamento)<input name="note" maxLength={300} placeholder="Ex.: pago em espécie na CredMaisPay" /></label>
      <p className="form-microcopy !m-0">A baixa cancela os lembretes pendentes e o boleto aberto no Asaas (automaticamente). Fica registrada na auditoria.</p>
      <label className="cancel-confirm"><input type="checkbox" required /> Confirmo que o valor entrou na conta</label>
      <button className="button-primary !min-h-9" type="submit"><CheckCircle2 size={13} /> Confirmar pagamento</button>
    </form>
  </details>;
}
