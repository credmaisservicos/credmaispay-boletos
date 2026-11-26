import { PendingSubmit } from "@/components/pending-submit";
import { ModalAction } from "@/components/modal-action";
import type { ReactNode } from "react";
import { XCircle } from "lucide-react";

/** Standard reasons for cancelling a sale (store request and operator), so reports group them. */
/** Why a sale can no longer be cancelled (database rule private.sale_cancel_blocker). */
export const CANCEL_BLOCKED: Record<string, string> = {
  delivered: "Produto entregue: a venda não pode mais ser cancelada.",
  advance_sent: "A antecipação já foi enviada à loja: a venda não pode mais ser cancelada.",
};
export const SALE_CANCEL_REASONS = ["Cliente desistiu da compra", "Produto com defeito", "Venda registrada com erro", "Suspeita de fraude", "Outro motivo"];

/**
 * Collapsed cancellation form with mandatory reason and explicit confirmation, so a cancel never
 * happens with a single click. The server action and the database re-check permissions.
 * With `reasons`, the reason is a standard choice (reason_choice) plus optional details (reason_note);
 * without, a free text (reason). `preview` shows what the cancellation does before confirming.
 */
export function CancelForm({ action, hidden, summary, warning, button, confirm = true, reasons = [], preview }: {
  action: (formData: FormData) => Promise<void>;
  hidden: Record<string, string>;
  summary: string;
  warning: string;
  button: string;
  confirm?: boolean;
  /** Standard reasons offered in a select (details stay optional). */
  reasons?: string[];
  preview?: ReactNode;
}) {
  return <ModalAction label={summary} tone="danger">
    <form action={action} className="boleto-form">
      {Object.entries(hidden).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
      <p className="form-microcopy !m-0">{warning}</p>
      {reasons.length > 0 ? <>
        <label>Motivo (obrigatório)<select name="reason_choice" required defaultValue=""><option value="" disabled>Escolha o motivo</option>{reasons.map((reason) => <option key={reason} value={reason}>{reason}</option>)}</select></label>
        <label>Detalhes (opcional)<input name="reason_note" maxLength={200} placeholder="Ex.: cliente vai comprar à vista" /></label>
      </> : <label>Motivo (obrigatório)<input name="reason" required minLength={3} maxLength={300} /></label>}
      {preview}
      {confirm && <label className="cancel-confirm"><input type="checkbox" name="confirm" value="yes" required /> Confirmo o cancelamento</label>}
      <PendingSubmit className="button-secondary button-danger !min-h-9"><XCircle size={13} /> {button}</PendingSubmit>
    </form>
  </ModalAction>;
}

export type SaleCancellationPreview = {
  status: string; open_installments: number; open_cents: number; paid_installments: number; scheduled_reminders: number;
  pending_payouts?: number; pending_payouts_cents?: number; entry_status: string; entry_cents: number;
};

const brl = (cents: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(cents / 100);
const ENTRY: Record<string, string> = {
  not_required: "sem entrada", pending: "entrada pendente: o Pix é cancelado", paid: "entrada já paga: mantida (sem estorno)", cancelled: "entrada já cancelada",
};

/** What cancelling the sale does, computed in the database (no refund and no partial cancellation). */
export function SaleCancellationEffect({ preview }: { preview: SaleCancellationPreview | null }) {
  if (!preview) return null;
  return <div className="cancel-preview" role="note">
    <strong>Ao cancelar:</strong>
    <ul>
      <li>{preview.open_installments} parcela(s) em aberto canceladas ({brl(Number(preview.open_cents))}) e {preview.scheduled_reminders} lembrete(s) cancelado(s)</li>
      <li>{preview.paid_installments} parcela(s) paga(s) mantida(s), sem estorno</li>
      {typeof preview.pending_payouts === "number" && <li>{preview.pending_payouts > 0 ? `Antecipação ainda não enviada à loja (${brl(Number(preview.pending_payouts_cents))}): cancelada junto com a venda` : "Nenhuma antecipação pendente de envio"}</li>}
      <li>{Number(preview.entry_cents) > 0 ? `Entrada de ${brl(Number(preview.entry_cents))}: ${ENTRY[preview.entry_status] ?? preview.entry_status}` : "Sem entrada"}</li>
    </ul>
  </div>;
}
