import { reverseManualEntryPayment, reverseManualPayment } from "@/app/actions/payment-reversal";
import { ConfirmAction } from "@/components/confirm-action";

/** Finance/admin only: undoes a manual write-off while the store payout was not sent to the bank yet. */
export function ReversePaymentForm({ kind, id, returnTo }: { kind: "installment" | "entry"; id: string; returnTo: string }) {
  return <ConfirmAction
    action={kind === "installment" ? reverseManualPayment : reverseManualEntryPayment}
    hidden={{ [kind === "installment" ? "installment_id" : "sale_id"]: id, return_to: returnTo }}
    label="Desfazer baixa"
    warning={`Para baixa manual feita por engano. ${kind === "installment" ? "A parcela" : "A entrada"} volta a ficar em aberto. A antecipação da loja (uma por venda) não muda. Só em vendas antigas, com repasse por parcela, a baixa é desfeita apenas enquanto esse repasse não foi enviado ao banco. Confira antes no banco se o cliente não pagou o boleto ou Pix. Fica registrado na auditoria.`}
    confirmLabel="Confirmo que o pagamento não entrou">
    <label>Motivo (obrigatório)<input name="reason" required minLength={3} maxLength={300} /></label>
  </ConfirmAction>;
}

const MESSAGES: Record<string, string> = {
  "desfazer-repasse": "Não foi possível desfazer a baixa: o pagamento à loja já foi enviado ao banco. Resolva o valor com a loja e o financeiro.",
  "desfazer-banco": "Não foi possível desfazer: só uma baixa manual pode ser desfeita. Pagamentos confirmados pelo banco não são desfeitos.",
  "desfazer-baixa": "Não foi possível desfazer a baixa. Informe o motivo e confira se o pagamento ainda está registrado.",
};

/** Result banner for the actions above (`baixa=desfeita` or `erro=desfazer-*`). */
export function ReversalNotice({ baixa, erro }: { baixa?: string; erro?: string }) {
  if (baixa === "desfeita") return <div className="info-banner" role="status">Baixa desfeita. O pagamento voltou a ficar em aberto.</div>;
  const message = erro?.startsWith("desfazer-") ? MESSAGES[erro] : undefined;
  return message ? <div className="form-error mb-4" role="alert">{message}</div> : null;
}
