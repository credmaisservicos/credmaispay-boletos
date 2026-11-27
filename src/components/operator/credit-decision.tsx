"use client";

import { useActionState, useEffect, useRef, useState, type FormEvent } from "react";
import { reviewApplication } from "@/app/actions/applications";
import { calculateInstallmentTerms, formatInstallmentBreakdown, paymentComposition, PAYMENT_FREQUENCY_LABELS, type PaymentFrequency } from "@/lib/billing/payment-terms";
import { addDays } from "@/lib/ui/dates";
import { parseMoneyCents } from "@/lib/ui/money";
import { DECISION_HOLD_EVENT, REQUEST_DOCUMENT_EVENT } from "@/components/operator/credit-viewer";
import { COMPANY_DOCUMENT_REQUESTS, COMPANY_REPRESENTATION_LABEL, CompanyApproval, type ApprovalCompany } from "@/components/operator/company-approval";
import { CreditLimitSummary, type CreditExposure } from "@/components/operator/credit-limit-summary";

type Action = "approved" | "needs_information" | "rejected";
const SEGMENTS: { value: Action; label: string }[] = [
  { value: "approved", label: "Aprovar" },
  { value: "needs_information", label: "Ajuste" },
  { value: "rejected", label: "Recusar" },
];
const DOC_GROUPS = [["identity", "Identidade"], ["address", "Endereço"], ["bank_statement", "Extratos"], ["income", "Renda"], ["other", "Outro"]] as const;
/** Ready-made messages (editable after choosing). They only fill the field: the analyst still reads and sends. */
const TEMPLATES: Record<Exclude<Action, "approved">, { label: string; text: string; docs?: string[] }[]> = {
  needs_information: [
    { label: "Falta comprovante", text: "Envie um comprovante de renda (holerite ou extrato de benefício).", docs: ["income"] },
    { label: "Foto ilegível", text: "A foto do documento ficou ilegível. Envie de novo, sem cortes e com boa luz.", docs: ["identity"] },
    { label: "Endereço", text: "Envie um comprovante de endereço em nome do cliente, emitido nos últimos 90 dias.", docs: ["address"] },
    { label: "Extrato", text: "Envie o extrato bancário do mês mais recente, legível e completo.", docs: ["bank_statement"] },
  ],
  rejected: [
    { label: "Renda incompatível", text: "Renda comprovada incompatível com o valor das parcelas." },
    { label: "Documentos divergentes", text: "Documentos com divergência de dados do cliente." },
    { label: "Comprometimento alto", text: "Extratos indicam comprometimento de renda elevado." },
    { label: "Parcelas em atraso", text: "Cliente com parcelas em atraso em outra compra." },
  ],
};
const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const brl = (cents: number) => currency.format(cents / 100);
/** Time the analyst has to undo before the decision is really sent. */
const UNDO_MS = 8000;

export type CreditDecisionProps = {
  applicationId: string;
  company?: ApprovalCompany | null;
  exposure?: CreditExposure;
  storeExposure?: CreditExposure;
  customerName: string;
  proposedAmount: number;
  cashPrice?: number | null;
  proposedEntry: number;
  proposedInstallmentCount: number;
  proposedInstallmentCents: number;
  paymentFrequency: PaymentFrequency;
  defaultAddonRateBps: number;
  maxInstallments: number;
  today: string;
  validDays: number;
  incomeCents: number | null;
  queueReturn: string;
  aiRequest: { text: string; documents: string[] } | null;
};

/**
 * Decision panel of the sequence screen. Choosing Aprovar/Ajuste/Recusar (button or key A/J/R) never sends anything:
 * "Registrar" starts an 8 s countdown with "Desfazer" and only then submits the form. The AI is not consulted here.
 */
export function CreditDecision({ applicationId, company, exposure, storeExposure, customerName, proposedAmount, cashPrice, proposedEntry, proposedInstallmentCount, proposedInstallmentCents, paymentFrequency, defaultAddonRateBps, maxInstallments, today, validDays, incomeCents, queueReturn, aiRequest }: CreditDecisionProps) {
  const [state, formAction, pending] = useActionState(reviewApplication, {});
  const [action, setAction] = useState<Action>("approved");
  const [saleAmount, setSaleAmount] = useState((proposedAmount / 100).toFixed(2));
  const [entry, setEntry] = useState((proposedEntry / 100).toFixed(2));
  const [count, setCount] = useState(String(proposedInstallmentCount));
  const [rate, setRate] = useState((defaultAddonRateBps / 100).toFixed(2));
  const [reason, setReason] = useState("");
  const [docs, setDocs] = useState<string[]>([]);
  const [waiting, setWaiting] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const confirmed = useRef(false);
  const waitingRef = useRef(false);
  const saleCents = parseMoneyCents(saleAmount), entryCents = parseMoneyCents(entry), rateBps = rate === "" ? NaN : Math.round(Number(rate) * 100);
  let quote: ReturnType<typeof calculateInstallmentTerms> | null = null;
  try { quote = calculateInstallmentTerms({ saleAmountCents: saleCents, entryCents, count: Number(count), rateBps }); } catch { /* The analyst is still editing incomplete terms. */ }
  const entryTooHigh = saleCents > 0 && entryCents >= (cashPrice ?? saleCents);
  const saleTooHigh = saleCents > proposedAmount;
  const validQuote = quote && !entryTooHigh && !saleTooHigh ? quote : null;
  const commitment = quote && incomeCents && paymentFrequency === "monthly" ? Math.round(quote.installmentCents / incomeCents * 100) : null;
  const overLimit = Boolean(quote && exposure && exposure.open_cents + saleCents - entryCents > exposure.limit_cents);
  const reasonRequired = action !== "approved" || overLimit;
  const invalid = (action === "approved" && (!quote || saleTooHigh || entryTooHigh)) || (action === "needs_information" && docs.length === 0) || (reasonRequired && reason.trim().length < 3);

  // "Pedir novo envio" in the viewer and the keys A/J/R only prepare this panel; nothing is submitted.
  useEffect(() => {
    const onRequest = (event: Event) => {
      // While the countdown runs, what the analyst confirmed must be what is sent.
      if (waitingRef.current) return;
      const detail = (event as CustomEvent<{ group: string; label: string }>).detail;
      setAction("needs_information");
      setDocs([detail.group]);
      setReason(`Envie novamente o documento: ${detail.label}. Ele precisa estar legível e completo.`);
    };
    window.addEventListener(REQUEST_DOCUMENT_EVENT, onRequest);
    return () => {
      window.removeEventListener(REQUEST_DOCUMENT_EVENT, onRequest);
      if (timer.current) { clearTimeout(timer.current); window.dispatchEvent(new CustomEvent(DECISION_HOLD_EVENT, { detail: false })); }
    };
  }, []);

  const hold = (value: boolean) => {
    waitingRef.current = value;
    setWaiting(value);
    window.dispatchEvent(new CustomEvent(DECISION_HOLD_EVENT, { detail: value }));
  };
  const start = () => {
    if (invalid || waiting || pending) return;
    hold(true);
    timer.current = setTimeout(() => {
      timer.current = null;
      confirmed.current = true;
      form.current?.requestSubmit();
      hold(false);
    }, UNDO_MS);
  };
  const undo = () => { if (timer.current) clearTimeout(timer.current); timer.current = null; hold(false); };
  // React runs the server action unless the submit event is cancelled: only the delayed call goes through.
  const onSubmitCapture = (event: FormEvent<HTMLFormElement>) => {
    if (confirmed.current) { confirmed.current = false; return; }
    event.preventDefault();
    start();
  };

  return <div className="cd" id="analysis-decision">
    <form ref={form} action={formAction} className="cd-form" onSubmitCapture={onSubmitCapture} inert={waiting}>
      <input type="hidden" name="mode" value="analise" /><input type="hidden" name="application_id" value={applicationId} /><input type="hidden" name="queue_return" value={queueReturn} />
      <span className="cd-kicker">Decisão humana · a IA só sugere</span>
      <fieldset className="cd-seg">
        <legend className="screen-reader-only">Resultado da análise</legend>
        {SEGMENTS.map(({ value, label }) => <label key={value} className={action === value ? "is-on" : undefined}>
          <input type="radio" name="action" value={value} checked={action === value} onChange={() => setAction(value)} />{label}</label>)}
      </fieldset>

      {action === "approved" && <>
        {company && <CompanyApproval company={company} />}
        {exposure && quote && <CreditLimitSummary exposure={exposure} newCents={saleCents - entryCents} />}
        {storeExposure && quote && <CreditLimitSummary store exposure={storeExposure} newCents={saleCents - entryCents} />}
        <div className="cd-grid">
          <div><label htmlFor="approved_sale_amount">Valor aprovado (R$)</label><input id="approved_sale_amount" name="approved_sale_amount" type="text" placeholder="1.500,00" value={saleAmount} onChange={(event) => setSaleAmount(event.target.value)} readOnly={cashPrice != null} required inputMode="decimal" aria-invalid={saleTooHigh || undefined} /></div>
          <div><label htmlFor="approved_entry">Entrada (R$)</label><input id="approved_entry" name="approved_entry" type="text" value={entry} onChange={(event) => setEntry(event.target.value)} required inputMode="decimal" aria-invalid={entryTooHigh || undefined} /></div>
          <div><label htmlFor="approved_installment_count">Parcelas (máx. {maxInstallments})</label><input id="approved_installment_count" name="approved_installment_count" type="number" min="1" max={maxInstallments} value={count} onChange={(event) => setCount(event.target.value)} required /></div>
          <div><label htmlFor="approved_addon_percent">Acréscimo (%)</label><input id="approved_addon_percent" name="approved_addon_percent" type="number" min="0" max="100" step="0.01" value={rate} onChange={(event) => setRate(event.target.value)} required inputMode="decimal" /></div>
        </div>
        {entryTooHigh && <p className="cd-error" role="alert">{cashPrice != null ? `A entrada precisa ser menor que o preço à vista de ${brl(cashPrice)}.` : "A entrada precisa ser menor que o valor aprovado."}</p>}
        {saleTooHigh && <p className="cd-error" role="alert">O valor aprovado precisa caber no valor solicitado.</p>}
        <div className="cd-sim" aria-live="polite">
          <span>Simulador · a loja propôs {proposedInstallmentCount}× {brl(proposedInstallmentCents)} ({PAYMENT_FREQUENCY_LABELS[paymentFrequency].toLowerCase()})</span>
          <strong>{validQuote ? formatInstallmentBreakdown(Number(count), validQuote.totalCents, brl) : "Confira os valores"}</strong>
          {validQuote && <>
            <small>Total parcelado {brl(validQuote.totalCents)}{commitment !== null ? ` · comprometimento ${commitment}% da renda` : ""}</small>
            <dl>{paymentComposition({ saleAmountCents: saleCents, entryCents, cashPriceCents: cashPrice, totalInstallmentsCents: validQuote.totalCents })
              .map(({ label, cents }) => <div key={label} className="flex flex-wrap justify-between gap-x-2">
                <dt><span>{label}</span></dt><dd><small className="tabular-nums">{brl(cents)}</small></dd>
              </div>)}</dl>
            <small>O CET anual é calculado no contrato com os vencimentos finais.</small>
          </>}
          <div className="cd-counts" role="group" aria-label="Simular outra quantidade de parcelas">{[3, 6, 9, 12, 18, 24].filter((value) => value <= maxInstallments).map((value) => <button key={value} type="button" aria-pressed={Number(count) === value} onClick={() => setCount(String(value))}>{value}×</button>)}</div>
        </div>
        <div><label htmlFor="valid_until">Aprovação válida até</label><input id="valid_until" name="valid_until" type="date" min={today} defaultValue={addDays(today, validDays)} required /></div>
      </>}

      <div><label htmlFor="decision-reason">{action === "approved" ? overLimit ? "Justificativa para exceder o limite (visível para a loja)" : "Observação para a loja (opcional)" : action === "rejected" ? "Motivo da recusa" : "Mensagem para a loja"}</label>
        <textarea id="decision-reason" name="reason" rows={3} value={reason} onChange={(event) => setReason(event.target.value)} minLength={reasonRequired ? 3 : undefined} maxLength={500} required={reasonRequired} placeholder={action === "needs_information" ? "Ex.: extrato do mês mais recente legível." : reasonRequired ? "A loja verá este motivo." : "Opcional."} /></div>
      {action !== "approved" && (!company || action === "needs_information") && <div className="cd-chips" aria-label="Mensagens prontas">{(company ? COMPANY_DOCUMENT_REQUESTS : TEMPLATES[action]).map((template) => <button key={template.label} type="button" onClick={() => { setReason(template.text); if (template.docs) setDocs(template.docs); }}>{template.label}</button>)}</div>}
      {action === "needs_information" && <fieldset className="cd-docs"><legend>Documentos que a loja deve reenviar</legend>
        {DOC_GROUPS.map(([value, label]) => <label key={value}><input type="checkbox" name="requested_documents" value={value} checked={docs.includes(value)} onChange={(event) => setDocs((current) => event.target.checked ? [...current, value] : current.filter((item) => item !== value))} /> {company && value === "income" ? COMPANY_REPRESENTATION_LABEL : label}</label>)}</fieldset>}
      {action === "needs_information" && docs.length === 0 && <p className="cd-hint" role="status">Marque ao menos um documento.</p>}
      {aiRequest && <button type="button" className="cd-ghost" onClick={() => { setAction("needs_information"); setReason(aiRequest.text); setDocs(aiRequest.documents); }}>Pedir o que a IA apontou</button>}
      {state.message && <p className="cd-error" role="alert">{state.message}</p>}
      <button className="cd-send" type="submit" disabled={invalid || waiting || pending}>{pending ? "Salvando…" : waiting ? "Enviando em instantes…" : "Registrar e ir para a próxima"}</button>
      <p className="cd-hint">Depois de registrar, você tem 8 segundos para desfazer. Atalhos A, J e R só escolhem a opção.</p>
    </form>
    {waiting && <div className="cd-toast" role="status"><span>Registrando {action === "approved" ? "aprovação" : action === "rejected" ? "recusa" : "pedido de ajuste"} de {customerName}…</span><i aria-hidden="true" /><button type="button" onClick={undo}>Desfazer</button></div>}
  </div>;
}
