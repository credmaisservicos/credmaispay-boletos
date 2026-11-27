"use client";

import { useActionState, useState } from "react";
import { Check, MessageSquareWarning, X } from "lucide-react";
import { reviewApplication } from "@/app/actions/applications";
import { calculateInstallmentTerms, formatInstallmentBreakdown, paymentComposition, PAYMENT_FREQUENCY_LABELS, type PaymentFrequency } from "@/lib/billing/payment-terms";
import { formatCents } from "@/lib/format";
import { addDays } from "@/lib/ui/dates";
import { parseMoneyCents } from "@/lib/ui/money";
import { COMPANY_DOCUMENT_REQUESTS, COMPANY_REPRESENTATION_LABEL, CompanyApproval, type ApprovalCompany } from "@/components/operator/company-approval";
import { CreditLimitSummary, type CreditExposure } from "@/components/operator/credit-limit-summary";

type Props = {
  applicationId: string;
  company?: ApprovalCompany | null;
  exposure?: CreditExposure;
  storeExposure?: CreditExposure;
  proposedAmount: number;
  cashPrice?: number | null;
  proposedEntry: number;
  proposedInstallmentCount: number;
  paymentFrequency: PaymentFrequency;
  defaultAddonRateBps: number;
  /** Installment limit of the store (platform or segment); the database refuses more. */
  maxInstallments: number;
  /** Current date in Brazil, computed on the server. */
  today: string;
};

const ACTIONS = [
  { value: "approved", label: "Aprovar", icon: Check },
  { value: "needs_information", label: "Devolver à loja", icon: MessageSquareWarning },
  { value: "rejected", label: "Recusar", icon: X },
] as const;

/** Ready-made reasons (editable after choosing). The decision itself stays with the analyst. */
const REASON_TEMPLATES: Record<"rejected" | "needs_information", string[]> = {
  rejected: [
    "Renda comprovada incompatível com o valor das parcelas.",
    "Documentos com divergência de dados do cliente.",
    "Extratos indicam comprometimento de renda elevado.",
    "Cliente com parcelas em atraso em outra compra.",
  ],
  needs_information: [
    "Envie o extrato bancário do mês mais recente, legível e completo.",
    "Envie um comprovante de endereço em nome do cliente, emitido nos últimos 90 dias.",
    "Envie a foto do documento (RG ou CNH) frente e verso, sem cortes.",
    "Envie um comprovante de renda (holerite ou extrato de benefício).",
  ],
};

/** `aiRequest`: draft of "Pedir informação" built from the AI document findings (the analyst edits and sends). */
export function DecisionForm({ applicationId, company, exposure, storeExposure, proposedAmount, cashPrice, proposedEntry, proposedInstallmentCount, paymentFrequency, defaultAddonRateBps, maxInstallments, today, validDays = 7, mode, aiRequest, queueReturn, requestDocuments = false }: Props & { validDays?: number; mode?: "analise"; aiRequest?: { text: string; documents: string[] } | null; queueReturn?: string; requestDocuments?: boolean }) {
  const [requestedDocs, setRequestedDocs] = useState<string[]>([]);
  const [actionType, setActionType] = useState<(typeof ACTIONS)[number]["value"]>(requestDocuments ? "needs_information" : "approved");
  const [state, formAction, pending] = useActionState(reviewApplication, {});
  const [saleAmount, setSaleAmount] = useState((proposedAmount / 100).toFixed(2));
  const [entry, setEntry] = useState((proposedEntry / 100).toFixed(2));
  const [count, setCount] = useState(String(proposedInstallmentCount));
  const [rate, setRate] = useState((defaultAddonRateBps / 100).toFixed(2));
  const [reasons, setReasons] = useState({ approved: "", rejected: "", needs_information: "" });
  const setReason = (value: string) => setReasons((current) => ({ ...current, [actionType]: value }));
  const saleCents = parseMoneyCents(saleAmount);
  const entryCents = parseMoneyCents(entry);
  const rateBps = rate === "" ? NaN : Math.round(Number(rate) * 100);
  let quote: ReturnType<typeof calculateInstallmentTerms> | null = null;
  try {
    quote = calculateInstallmentTerms({ saleAmountCents: saleCents, entryCents, count: Number(count), rateBps });
  } catch { /* The operator is still editing incomplete terms. */ }
  const entryTooHigh = saleCents > 0 && entryCents >= (cashPrice ?? saleCents);
  const saleTooHigh = saleCents > proposedAmount;
  const overLimit = Boolean(quote && exposure && exposure.open_cents + saleCents - entryCents > exposure.limit_cents);
  const reasonRequired = actionType !== "approved" || overLimit;
  const changed = saleCents !== proposedAmount || entryCents !== proposedEntry || Number(count) !== proposedInstallmentCount || rateBps !== defaultAddonRateBps;

  return <section className="decision-dark-card detail-card" id="analise" tabIndex={-1} aria-labelledby="decision-title">
    <div className="form-panel-heading"><div><h2 id="decision-title">Registrar decisão</h2><p>A decisão é manual e fica registrada com autor e horário.</p></div></div>
    <form action={formAction} className="decision-form">
      {mode && <input type="hidden" name="mode" value={mode} />}<input type="hidden" name="application_id" value={applicationId} />
      {queueReturn && <input type="hidden" name="queue_return" value={queueReturn} />}
      <fieldset className="decision-choice">
        <legend className="screen-reader-only">Resultado da análise</legend>
        {ACTIONS.map(({ value, label, icon: Icon }) => <label key={value} className={`is-${value}`}>
          <input type="radio" name="action" value={value} checked={actionType === value} onChange={() => setActionType(value)} />
          <Icon size={14} aria-hidden /> {label}
        </label>)}
      </fieldset>

      {actionType === "approved" && <>
        {company && <CompanyApproval company={company} />}
        {exposure && quote && <CreditLimitSummary exposure={exposure} newCents={saleCents - entryCents} />}
        {storeExposure && quote && <CreditLimitSummary store exposure={storeExposure} newCents={saleCents - entryCents} />}
        <div className="form-grid">
          <div className="form-field"><label htmlFor="approved_sale_amount">Valor aprovado (R$)</label><input id="approved_sale_amount" name="approved_sale_amount" type="text" placeholder="1.500,00" value={saleAmount} onChange={(event) => setSaleAmount(event.target.value)} readOnly={cashPrice != null} required inputMode="decimal" aria-invalid={saleTooHigh || undefined} /><small className={saleTooHigh ? "field-error" : "form-microcopy"}>{cashPrice != null ? "Preço da proposta com a comissão incluída." : saleTooHigh ? `O valor aprovado pode ser de até ${formatCents(proposedAmount)}.` : `Proposto: ${formatCents(proposedAmount)} (máximo)`}</small></div>
          <div className="form-field"><label htmlFor="approved_entry">Entrada (R$)</label><input id="approved_entry" name="approved_entry" type="text" value={entry} onChange={(event) => setEntry(event.target.value)} required inputMode="decimal" aria-invalid={entryTooHigh || undefined} /><small className={entryTooHigh ? "field-error" : "form-microcopy"}>{entryTooHigh ? (cashPrice != null ? `A entrada precisa ser menor que o preço à vista de ${formatCents(cashPrice)}.` : "A entrada precisa ser menor que o valor aprovado.") : `Proposta: ${formatCents(proposedEntry)}`}</small></div>
          <div className="form-field"><label htmlFor="approved_installment_count">Parcelas</label><input id="approved_installment_count" name="approved_installment_count" type="number" min="1" max={maxInstallments} value={count} onChange={(event) => setCount(event.target.value)} required /><small className="form-microcopy">Proposto: {proposedInstallmentCount}x · {PAYMENT_FREQUENCY_LABELS[paymentFrequency]} · máximo {maxInstallments}x</small></div>
          <div className="form-field"><label htmlFor="approved_addon_percent">Acréscimo por parcela (%)</label><input id="approved_addon_percent" name="approved_addon_percent" type="number" min="0" max="100" step="0.01" value={rate} onChange={(event) => setRate(event.target.value)} required inputMode="decimal" /><small className="form-microcopy">Padrão da frequência: {(defaultAddonRateBps / 100).toFixed(2).replace(".", ",")}%</small></div>
        </div>
        <div className="quote-card is-compact" aria-live="polite">
          <small>Condições que a loja vai receber{changed ? " · ajustadas" : ""}</small>
          {quote && !entryTooHigh && !saleTooHigh ? <>
            <strong>{formatInstallmentBreakdown(Number(count), quote.totalCents, formatCents)}</strong>
            <dl>
              <div><dt>Acréscimo por parcela</dt><dd>{formatCents(quote.surchargePerInstallmentCents)}</dd></div>
              <div><dt>Total parcelado</dt><dd>{formatCents(quote.totalCents)}</dd></div>
              {paymentComposition({ saleAmountCents: saleCents, entryCents, cashPriceCents: cashPrice, totalInstallmentsCents: quote.totalCents })
                .map(({ label, cents }) => <div key={label}><dt>{label}</dt><dd>{formatCents(cents)}</dd></div>)}
            </dl>
            <p className="form-microcopy">O CET anual é calculado no contrato com os vencimentos finais.</p>
          </> : <p>Confira valor, entrada, parcelas e taxa.</p>}
        </div>
        <div className="form-field"><label htmlFor="valid_until">Aprovação válida até</label><input id="valid_until" name="valid_until" type="date" min={today} defaultValue={addDays(today, validDays)} required /><small className="form-microcopy">Depois dessa data a loja não consegue concluir a venda.</small></div>
      </>}

      {actionType === "needs_information" && <>
        <p className="form-microcopy">A loja recebe o pedido e a ficha fica em <strong>Aguardando a loja</strong> até ser reenviada.</p>
        <fieldset className="weekday-picker" aria-describedby="decision-documents-hint"><legend>Documentos que a loja deve enviar</legend>
          <p id="decision-documents-hint" className="form-microcopy">Selecione pelo menos um documento.</p>
          {[["identity", "RG ou CNH"], ["address", "Comprovante de endereço"], ["bank_statement", "Extratos bancários"], ["income", company ? COMPANY_REPRESENTATION_LABEL : "Comprovante de renda"], ["other", "Outro documento"]].map(([value, label]) => <label key={value}><input type="checkbox" name="requested_documents" value={value} checked={requestedDocs.includes(value)} onChange={(event) => setRequestedDocs((current) => event.target.checked ? [...current, value] : current.filter((item) => item !== value))} /> {label}</label>)}
        </fieldset>
      </>}
      <div className="form-field"><label htmlFor="decision-reason">{actionType === "approved" ? overLimit ? "Justificativa para exceder o limite (visível para a loja)" : "Observação para a loja (opcional)" : actionType === "rejected" ? "Motivo da recusa" : "Instruções para a loja"}</label><textarea id="decision-reason" name="reason" value={reasons[actionType]} onChange={(event) => setReason(event.target.value)} minLength={reasonRequired ? 3 : undefined} maxLength={500} required={reasonRequired} placeholder={actionType === "needs_information" ? "Ex.: envie o extrato do último mês, completo e legível." : reasonRequired ? "A loja verá este motivo." : "Opcional."} /></div>
      {aiRequest && <button type="button" className="button-secondary ai-request-button" onClick={() => { setActionType("needs_information"); setReasons((current) => ({ ...current, needs_information: aiRequest.text })); setRequestedDocs(aiRequest.documents); }}><MessageSquareWarning size={14} aria-hidden /> Pedir o que a IA apontou</button>}
      {actionType !== "approved" && (!company || actionType === "needs_information") && <details className="decision-templates"><summary className="disclosure-button">Modelos de motivo</summary><div className="reason-templates">{company ? COMPANY_DOCUMENT_REQUESTS.map(({ label, text, docs }) => <button key={label} type="button" className="filter-chip" onClick={() => { setReason(text); setRequestedDocs(docs); }}>{label}</button>) : REASON_TEMPLATES[actionType].map((text) => <button key={text} type="button" className="filter-chip" onClick={() => setReason(text)}>{text}</button>)}</div></details>}
      {state.message && <p className="decision-error" role="alert">{state.message}</p>}
      <button className={`button-primary decision-submit is-${actionType}`} type="submit" aria-busy={pending} disabled={pending || (actionType === "approved" && (!quote || saleTooHigh || entryTooHigh)) || (actionType === "needs_information" && requestedDocs.length === 0)}>
        {pending ? "Salvando…" : actionType === "approved" ? <><Check size={14} aria-hidden="true" /> Registrar aprovação</> : actionType === "rejected" ? <><X size={14} aria-hidden="true" /> Registrar recusa</> : <><MessageSquareWarning size={14} aria-hidden="true" /> Enviar pedido à loja</>}
      </button>
      {actionType === "approved" && <p className="decision-footnote">Diferenças de centavos são distribuídas entre as parcelas para a soma fechar no total exato.</p>}
    </form>
  </section>;
}
