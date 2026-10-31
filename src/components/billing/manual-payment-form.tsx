import { CheckCircle2 } from "lucide-react";
import { markEntryPaid, markInstallmentPaid } from "@/app/actions/payments";

/**
 * Operator-only manual write-off (baixa). Rendered inside a <details> so it never takes the screen;
 * the server action and the database re-check the operator role.
 */
export function ManualPaymentForm({ kind, id, returnTo, today, label = "Dar baixa manual" }: {
  kind: "installment" | "entry";
  id: string;
  returnTo: string;
  today: string;
  label?: string;
}) {
  return <details className="boleto-details">
    <summary className="cursor-pointer font-semibold text-brand">{label}</summary>
    <form action={kind === "installment" ? markInstallmentPaid : markEntryPaid} className="boleto-form">
      <input type="hidden" name={kind === "installment" ? "installment_id" : "sale_id"} value={id} />
      <input type="hidden" name="return_to" value={returnTo} />
      <label>Data do pagamento<input name="paid_on" type="date" max={today} defaultValue={today} required /></label>
      <label>Observação (comprovante, forma de pagamento)<input name="note" maxLength={300} placeholder="Ex.: pago em espécie na CredMaisPay" /></label>
      <p className="form-microcopy !m-0">A baixa libera o repasse à loja e cancela os lembretes pendentes. Fica registrada na auditoria.</p>
      <button className="button-primary !min-h-9" type="submit"><CheckCircle2 size={13} /> Confirmar pagamento</button>
    </form>
  </details>;
}
