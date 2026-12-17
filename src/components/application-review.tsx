import type { ReactNode } from "react";
import { ReceiptText } from "lucide-react";
import { formatInstallmentBreakdown, PAYMENT_FREQUENCY_LABELS, type PaymentFrequency } from "@/lib/billing/payment-terms";
import { formatCalendarDate, formatCents } from "@/lib/format";
import { parseMoneyCents } from "@/lib/ui/money";

type Proposal = { saleAmountCents: number; entryAmountCents: number; totalCents: number | null; count: number; paymentFrequency: PaymentFrequency };

export function ApplicationReview({ values, buyerType, proposal, consentRequired, onEdit, children }: {
  values: Record<string, string>;
  buyerType: "individual" | "company";
  proposal: Proposal;
  consentRequired: boolean;
  onEdit: (stage: 0 | 1 | 2) => void;
  children: ReactNode;
}) {
  const company = buyerType === "company";
  const { saleAmountCents, entryAmountCents, totalCents, count, paymentFrequency } = proposal;
  const installment = totalCents === null ? "—" : formatInstallmentBreakdown(count, totalCents, formatCents);
  const address = [values.address_line, values.address_number, values.address_complement, values.neighborhood, values.city, values.state, values.postal_code].filter(Boolean).join(", ");

  return <section className="application-review form-panel lv-receipt">
    <div className="lv-receipt-head">
      <ReceiptText size={20} aria-hidden /><h2>Confira com o cliente</h2>
      <p>Esta é a proposta enviada à análise. A CredCompras confirma as condições finais.</p>
    </div>
    <div className="application-review-heading">
      <h3>{company ? "Empresa e representante" : "Cliente"}</h3>
      <button type="button" className="button-secondary" onClick={() => onEdit(0)}>{company ? "Conferir dados" : "Editar cliente"}</button>
    </div>
    {company && <dl>
      <div><dt>Empresa e CNPJ</dt><dd>{values.buyer_legal_name} · {values.buyer_cnpj}</dd></div>
      <div><dt>Endereço da empresa</dt><dd>{values.buyer_address}</dd></div>
    </dl>}
    <dl>
      <div><dt>{company ? "Nome e CPF do representante" : "Nome e CPF"}</dt><dd>{values.full_name} · {values.cpf}</dd></div>
      <div><dt>Nascimento</dt><dd>{values.birth_date ? formatCalendarDate(values.birth_date) : "—"}</dd></div>
      <div><dt>Contato</dt><dd>{values.phone} · {values.email}</dd></div>
      <div><dt>Endereço</dt><dd>{address}</dd></div>
      {!company && <div><dt>Profissão / renda mensal</dt><dd>{values.occupation || "Não informada"} · {values.monthly_income ? formatCents(parseMoneyCents(values.monthly_income)) : "Renda não informada"}</dd></div>}
    </dl>
    <div className="application-review-heading">
      <h3>Proposta</h3><button type="button" className="button-secondary" onClick={() => onEdit(1)}>Editar proposta</button>
    </div>
    <dl>
      <div><dt>Produto</dt><dd>{values.sale_description || "Não informado"}</dd></div>
      <div><dt>Venda / entrada</dt><dd>{formatCents(saleAmountCents)} / {entryAmountCents > 0 ? formatCents(entryAmountCents) : "sem entrada"}</dd></div>
      <div><dt>Parcelamento estimado</dt><dd>{installment} · {PAYMENT_FREQUENCY_LABELS[paymentFrequency]}</dd></div>
      <div><dt>Primeiro vencimento</dt><dd>{values.proposed_first_due_on ? formatCalendarDate(values.proposed_first_due_on) : "—"}</dd></div>
      <div><dt>Total das parcelas</dt><dd>{totalCents === null ? "—" : formatCents(totalCents)}</dd></div>
    </dl>
    <p className="lv-receipt-total"><span>Parcela estimada</span><strong>{installment}</strong></p>
    <div className="application-review-heading">
      <h3>Documentos</h3><button type="button" className="button-secondary" onClick={() => onEdit(2)}>Conferir documentos</button>
    </div>
    {children}
    <label className="consent-check">
      <input name="consent" type="checkbox" value="yes" required={consentRequired} />
      <span>O cliente apresentou documento original com foto e autorizou o envio dos dados e documentos à CredCompras para análise, contrato e cobrança desta compra, e o contato por WhatsApp, SMS, e-mail e telefone (<a href="/privacidade" target="_blank" rel="noreferrer" className="underline">Política de privacidade</a>).</span>
    </label>
  </section>;
}
