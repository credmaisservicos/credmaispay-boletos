import { CheckCircle2, QrCode } from "lucide-react";
import { createEntryCharge } from "@/app/actions/payments";
import { ManualPaymentForm } from "@/components/billing/manual-payment-form";
import { ReversePaymentForm } from "@/components/billing/reverse-payment-form";
import { CopyButton } from "@/components/copy-button";
import { PixQr } from "@/components/billing/pix-qr";
import { formatCents, formatDateTime, isFutureInstant } from "@/lib/ui/labels";

export type EntrySale = {
  id: string;
  entry_cents: number;
  entry_status: "not_required" | "pending" | "paid" | "cancelled";
  entry_charge_id: string | null;
  entry_pix_copy_paste: string | null;
  entry_charge_expires_at: string | null;
  entry_paid_at: string | null;
  entry_paid_method?: string | null;
};

const ERRORS: Record<string, string> = {
  "entrada-not_configured": "A integração com o banco CredMaisPay ainda não está configurada no servidor.",
  "entrada-failed": "O banco não gerou o Pix da entrada. Tente novamente em instantes.",
  "entrada-not_needed": "Esta venda não tem entrada pendente.",
};

/** Entry charged by CredMaisPay via Pix: shows the code to pay, its status, or the payment date. */
/** `manual` (operator only) adds the manual write-off for an entry received outside the Pix charge. */
export function EntryChargeCard({ sale, applicationId, error, manual }: { sale: EntrySale; applicationId: string; error?: string; manual?: { returnTo: string; today: string; canReverse?: boolean } }) {
  if (sale.entry_cents <= 0 || sale.entry_status === "not_required") return null;
  if (sale.entry_status === "cancelled") return <section className="detail-card"><h2>Entrada · {formatCents(sale.entry_cents)}</h2><p className="status-explainer !m-0">Entrada cancelada junto com a venda. Nenhum Pix deve ser pago.</p></section>;
  const active = Boolean(sale.entry_charge_id && sale.entry_pix_copy_paste) && isFutureInstant(sale.entry_charge_expires_at);

  return <section className="detail-card">
    <h2>Entrada · {formatCents(sale.entry_cents)}</h2>
    {sale.entry_status === "paid"
      ? <><p className="sale-complete-note !mb-0 !mt-2"><CheckCircle2 size={16} /> Entrada recebida pela CredMaisPay{sale.entry_paid_at ? ` em ${formatDateTime(sale.entry_paid_at)}` : ""}. O valor entra no repasse da loja.</p>
        {manual?.canReverse && sale.entry_paid_method === "manual" && <div className="mt-3"><ReversePaymentForm kind="entry" id={sale.id} returnTo={manual.returnTo} /></div>}</>
      : <>
        <p>O cliente paga a entrada à CredMaisPay por Pix. A confirmação chega automaticamente pelo banco.</p>
        {error && ERRORS[error] && <p className="decision-error mb-3" role="alert">{ERRORS[error]}</p>}
        {active ? <div className="pix-box">
          <PixQr value={sale.entry_pix_copy_paste!} />
          <small className="text-muted">O cliente aponta a câmera do app do banco para pagar aqui no balcão.</small>
          <label htmlFor={`pix-${sale.id}`}>Pix copia e cola</label>
          <textarea id={`pix-${sale.id}`} readOnly value={sale.entry_pix_copy_paste!} rows={3} />
          <div className="inline-actions"><CopyButton value={sale.entry_pix_copy_paste!} label="Copiar código Pix" /><small className="text-muted">Válido até {formatDateTime(sale.entry_charge_expires_at!)}</small></div>
        </div> : <form action={createEntryCharge}>
          <input type="hidden" name="sale_id" value={sale.id} />
          <input type="hidden" name="application_id" value={applicationId} />
          <button className="button-primary w-full" type="submit"><QrCode size={14} /> {sale.entry_charge_id ? "Gerar novo Pix (o anterior expirou)" : "Gerar Pix da entrada"}</button>
        </form>}
        {manual && <div className="mt-3"><ManualPaymentForm kind="entry" id={sale.id} returnTo={manual.returnTo} today={manual.today} label="Registrar entrada recebida por outro meio" /></div>}
      </>}
  </section>;
}
