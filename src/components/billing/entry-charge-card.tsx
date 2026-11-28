import { CheckCircle2 } from "lucide-react";
import { createEntryCharge } from "@/app/actions/payments";
import { EntryPaymentOptions, type AutomaticState } from "@/components/billing/entry-payment-options";
import { ManualPaymentForm } from "@/components/billing/manual-payment-form";
import { ReversePaymentForm } from "@/components/billing/reverse-payment-form";
import { formatCents, formatDateTime } from "@/lib/ui/labels";

export type EntrySale = {
  id: string;
  entry_cents: number;
  entry_status: "not_required" | "pending" | "paid" | "cancelled";
  entry_charge_id: string | null;
  entry_pix_copy_paste: string | null;
  entry_charge_expires_at: string | null;
  entry_paid_at: string | null;
  entry_paid_method?: string | null;
  entry_charge_method?: string | null;
  installment_cents?: number;
  installment_count?: number;
  total_installments_cents?: number;
};

const ERRORS: Record<string, string> = {
  "entrada-not_configured": "A integração com o banco CredMaisPay ainda não está configurada no servidor.",
  "entrada-failed": "O banco não gerou o Pix da entrada. Tente novamente em instantes.",
  "entrada-not_needed": "Esta venda não tem entrada pendente.",
  "entrada-store_document": "Complete o CNPJ ou CPF da loja no cadastro para gerar o Pix pago pela loja.",
  "entrada-unsupported_frequency": "Pix Automático vale só para vendas mensais ou semanais.",
  "entrada-unsupported_amounts": "As parcelas têm valores diferentes. Use o Pix comum para pagar a entrada.",
};

/** Entry charged by CredMaisPay via Pix: shows the code to pay, its status, or the payment date. */
/** `manual` (operator only) adds the manual write-off for an entry received outside the Pix charge. */
export function EntryChargeCard({ sale, applicationId, error, manual, automatic = null, canCharge = true }: { sale: EntrySale & { payment_frequency?: string | null }; applicationId: string; error?: string; canCharge?: boolean; manual?: { returnTo: string; today: string; canReverse?: boolean }; automatic?: AutomaticState }) {
  if (sale.entry_cents <= 0 || sale.entry_status === "not_required") return null;
  if (sale.entry_status === "cancelled") return <section className="detail-card"><h2>Entrada · {formatCents(sale.entry_cents)}</h2><p className="status-explainer !m-0">Entrada cancelada junto com a venda. Nenhum Pix deve ser pago.</p></section>;

  return <section className="detail-card">
    <h2>Entrada · {formatCents(sale.entry_cents)}</h2>
    {automatic?.status === "active" && <p className="status-explainer">Pix Automático ativo: cada parcela é debitada na conta do cliente no vencimento.</p>}
    {(automatic?.status === "cancelled" || automatic?.status === "refused") && <p className="status-explainer">Pix Automático {automatic.status === "refused" ? "não foi autorizado" : "cancelado"}: as parcelas seguem por boleto ou Pix comum.</p>}
    {sale.entry_status === "paid"
      ? <><p className="sale-complete-note !mb-0 !mt-2"><CheckCircle2 size={16} /> Entrada recebida pela CredMaisPay{sale.entry_paid_at ? ` em ${formatDateTime(sale.entry_paid_at)}` : ""}. Com o contrato aceito, o repasse segue o prazo da antecipação.</p>
        {manual?.canReverse && sale.entry_paid_method === "manual" && <div className="mt-3"><ReversePaymentForm kind="entry" id={sale.id} returnTo={manual.returnTo} /></div>}</>
      : <>
        <p>A entrada é paga à CredMaisPay: Pix ou cartão do cliente, ou, se o cliente pagou em dinheiro, Pix da loja. A confirmação chega automaticamente pelo banco.</p>
        {error && ERRORS[error] && <p className="decision-error mb-3" role="alert">{ERRORS[error]}</p>}
        {canCharge ? <EntryPaymentOptions sale={sale} applicationId={applicationId} action={createEntryCharge} automatic={automatic} automaticAvailable={sale.payment_frequency === "monthly" || sale.payment_frequency === "weekly"} />
          : <p className="status-explainer">Seu acesso não permite gerar a cobrança da entrada. Fale com o responsável da loja.</p>}
        {manual && <div className="mt-3"><ManualPaymentForm kind="entry" id={sale.id} returnTo={manual.returnTo} today={manual.today} label="Registrar entrada recebida por outro meio" /></div>}
      </>}
  </section>;
}
