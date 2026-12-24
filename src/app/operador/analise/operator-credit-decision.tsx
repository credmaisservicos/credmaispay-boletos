"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef, useState, type FormEvent } from "react";
import { reviewApplication } from "@/app/actions/applications";
import { calculateInstallmentTerms, formatInstallmentBreakdown, paymentComposition, PAYMENT_FREQUENCY_LABELS, type PaymentFrequency } from "@/lib/billing/payment-terms";
import { addDays } from "@/lib/ui/dates";
import { parseMoneyCents, percentToBps } from "@/lib/ui/money";
import { COMPANY_DOCUMENT_REQUESTS, COMPANY_REPRESENTATION_LABEL, type ApprovalCompany } from "@/lib/operator/company-approval";
import { DECISION_HOLD_EVENT, REQUEST_DOCUMENT_EVENT } from "./operator-document-viewer";
import { formatCents } from "@/lib/ui/labels";
import { useConfirmation } from "@/components/confirmation-dialog";

type Decision = "approved" | "needs_information" | "rejected";
type Exposure = { limit_cents: number; open_cents: number };
type Props = {
  applicationId: string;
  company?: ApprovalCompany | null;
  exposure?: Exposure;
  storeExposure?: Exposure;
  customerName: string;
  proposedAmount: number;
  cashPrice?: number | null;
  proposedEntry: number;
  proposedInstallmentCount: number;
  paymentFrequency: PaymentFrequency;
  defaultAddonRateBps: number;
  maxInstallments: number;
  today: string;
  validDays: number;
  incomeCents: number | null;
  queueReturn: string;
  nextHref?: string | null;
  aiRequest: { text: string; documents: string[] } | null;
};

const OPTIONS: { value: Decision; label: string }[] = [{ value: "approved", label: "Aprovar" }, { value: "needs_information", label: "Pedir info" }, { value: "rejected", label: "Recusar" }];
const DOC_GROUPS = [["identity", "Identidade"], ["address", "Endereço"], ["bank_statement", "Extratos"], ["income", "Renda"], ["other", "Outro"]] as const;
const TEMPLATES: Record<"needs_information" | "rejected", { label: string; text: string; docs?: string[] }[]> = {
  needs_information: [
    { label: "Comprovante de renda", text: "Envie um comprovante de renda legível e completo (holerite ou extrato de benefício).", docs: ["income"] },
    { label: "Documento ilegível", text: "A foto do documento ficou ilegível. Envie novamente, sem cortes e com boa luz.", docs: ["identity"] },
    { label: "Comprovante de endereço", text: "Envie um comprovante de endereço em nome do cliente, emitido nos últimos 90 dias.", docs: ["address"] },
    { label: "Extrato bancário", text: "Envie o extrato bancário mais recente, legível e completo.", docs: ["bank_statement"] },
  ],
  rejected: [
    { label: "Renda incompatível", text: "A renda comprovada é incompatível com o valor das parcelas." },
    { label: "Divergência documental", text: "Os documentos apresentam divergência nos dados do cliente." },
    { label: "Comprometimento de renda", text: "Os documentos indicam comprometimento elevado da renda." },
    { label: "Atrasos", text: "Há parcelas em atraso em outra compra." },
  ],
};
const money = (cents: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(cents / 100);
/** Editable Brazilian amount ("4.000,00"); parseMoneyCents on the client and on the server reads it back. */
const moneyInput = (cents: number) => new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(cents / 100);
/** Headline uses the larger installment; the one-cent remainder split goes to a second line. */
const offerHeadline = (count: number, totalCents: number) => {
  const base = Math.floor(totalCents / count);
  const extra = totalCents % count;
  return { title: `${count}x de ${money(extra ? base + 1 : base)}`, detail: extra ? formatInstallmentBreakdown(count, totalCents, money) : null };
};
const UNDO_MS = 3_000;

export function OperatorCreditDecision(props: Props) {
  const { applicationId, company, exposure, storeExposure, customerName, proposedAmount, cashPrice, proposedEntry, proposedInstallmentCount, paymentFrequency, defaultAddonRateBps, maxInstallments, today, validDays, incomeCents, queueReturn, nextHref, aiRequest } = props;
  const [state, formAction, pending] = useActionState(reviewApplication, {});
  const [action, setAction] = useState<Decision>("approved");
  const { ask, dialog } = useConfirmation();
  const [saleAmount, setSaleAmount] = useState(moneyInput(proposedAmount));
  const [entry, setEntry] = useState(moneyInput(proposedEntry));
  const [count, setCount] = useState(String(proposedInstallmentCount));
  const [rate, setRate] = useState((defaultAddonRateBps / 100).toFixed(2).replace(".", ","));
  const [reason, setReason] = useState("");
  const [docs, setDocs] = useState<string[]>([]);
  const [waiting, setWaiting] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const confirmed = useRef(false);
  const waitingRef = useRef(false);

  const saleCents = parseMoneyCents(saleAmount);
  const entryCents = parseMoneyCents(entry);
  const rateBps = percentToBps(rate);
  let quote: ReturnType<typeof calculateInstallmentTerms> | null = null;
  try { quote = calculateInstallmentTerms({ saleAmountCents: saleCents, entryCents, count: Number(count), rateBps }); } catch { /* Terms are incomplete while the analyst edits. */ }
  const entryTooHigh = saleCents > 0 && entryCents >= (cashPrice ?? saleCents);
  const saleTooHigh = saleCents > proposedAmount;
  const validQuote = quote && !entryTooHigh && !saleTooHigh ? quote : null;
  const commitment = validQuote && incomeCents && paymentFrequency === "monthly" ? Math.round(validQuote.installmentCents / incomeCents * 100) : null;
  const cpfOverLimit = Boolean(quote && exposure && exposure.open_cents + saleCents - entryCents > exposure.limit_cents);
  const storeOverLimit = Boolean(quote && storeExposure && storeExposure.open_cents + saleCents - entryCents > storeExposure.limit_cents);
  const reasonRequired = action !== "approved" || cpfOverLimit;
  const invalid = (action === "approved" && (!quote || saleTooHigh || entryTooHigh)) || (action === "needs_information" && docs.length === 0) || (reasonRequired && reason.trim().length < 3);

  useEffect(() => {
    const submittedForm = form.current;
    const onRequest = (event: Event) => {
      if (waitingRef.current) return;
      const detail = (event as CustomEvent<{ group: string; label: string }>).detail;
      setAction("needs_information");
      setDocs([detail.group]);
      setReason(`Envie novamente o documento: ${detail.label}. Ele precisa estar legível e completo.`);
    };
    window.addEventListener(REQUEST_DOCUMENT_EVENT, onRequest);
    return () => {
      window.removeEventListener(REQUEST_DOCUMENT_EVENT, onRequest);
      if (timer.current) {
        clearTimeout(timer.current);
        timer.current = null;
        confirmed.current = true;
        submittedForm?.requestSubmit();
        window.dispatchEvent(new CustomEvent(DECISION_HOLD_EVENT, { detail: false }));
      }
    };
  }, []);

  const hold = (value: boolean) => {
    waitingRef.current = value;
    setWaiting(value);
    window.dispatchEvent(new CustomEvent(DECISION_HOLD_EVENT, { detail: value }));
  };
  const sendNow = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    confirmed.current = true;
    form.current?.requestSubmit();
    hold(false);
  };
  const start = () => {
    if (invalid || waiting || pending) return;
    hold(true);
    timer.current = setTimeout(() => {
      timer.current = null;
      sendNow();
    }, UNDO_MS);
  };
  const undo = () => { if (timer.current) clearTimeout(timer.current); timer.current = null; hold(false); };
  const onSubmitCapture = (event: FormEvent<HTMLFormElement>) => {
    if (confirmed.current) { confirmed.current = false; return; }
    event.preventDefault();
    start();
  };

  // data-no-pop: form hints and live limits are inline guidance, not action results for the global pop.
  return <div className="a2-decision-wrap" id="analysis-decision" data-no-pop>
    <form ref={form} action={formAction} className="a2-decision-form" onSubmitCapture={onSubmitCapture} inert={waiting}>
      <input type="hidden" name="mode" value="analise" /><input type="hidden" name="application_id" value={applicationId} /><input type="hidden" name="queue_return" value={queueReturn} />
      <fieldset className="a2-decision-options"><legend className="screen-reader-only">Decisão</legend>{OPTIONS.map((option) => <label key={option.value} className={action === option.value ? "is-selected" : ""}><input type="radio" name="action" value={option.value} checked={action === option.value} onChange={() => setAction(option.value)} />{option.label}</label>)}</fieldset>

      {action === "approved" && <>
        {company && <fieldset className="a2-decision-company"><legend>Empresa compradora</legend><strong>{company.legal_name}</strong><p>CNPJ {company.cnpj}</p><p>{company.address}</p><label><input type="checkbox" name="company_representative_verified" value="yes" required /> Conferi os poderes do representante para assinar.</label></fieldset>}
        {exposure && <ExposureNotice title="Limite do CPF" exposure={exposure} amount={saleCents - entryCents} />}
        {storeExposure && <ExposureNotice title="Teto da carteira da loja" exposure={storeExposure} amount={saleCents - entryCents} />}
        {storeOverLimit && <p className="a2-alert is-warning">A proposta ultrapassa o teto da loja. A decisão continua sendo humana.</p>}
        <div className="a2-decision-fields">
          <label className="a2-field">Valor aprovado (R$)<input name="approved_sale_amount" inputMode="decimal" value={saleAmount} onChange={(event) => setSaleAmount(event.target.value)} readOnly={cashPrice != null} required aria-invalid={saleTooHigh || undefined} /></label>
          <label className="a2-field">Entrada (R$)<input name="approved_entry" inputMode="decimal" value={entry} onChange={(event) => setEntry(event.target.value)} required aria-invalid={entryTooHigh || undefined} /></label>
          <label className="a2-field">Parcelas · {PAYMENT_FREQUENCY_LABELS[paymentFrequency]}<input name="approved_installment_count" type="number" min="1" max={maxInstallments} value={count} onChange={(event) => setCount(event.target.value)} required /><small>Até {maxInstallments} parcelas</small></label>
          <label className="a2-field">Acréscimo (%)<input name="approved_addon_percent" inputMode="decimal" value={rate} onChange={(event) => setRate(event.target.value)} required /></label>
        </div>
        {entryTooHigh && <p className="a2-alert is-danger" role="alert">A entrada precisa ser menor que {cashPrice != null ? `o preço à vista de ${money(cashPrice)}` : "o valor aprovado"}.</p>}
        {saleTooHigh && <p className="a2-alert is-danger" role="alert">O valor aprovado não pode ultrapassar o valor solicitado.</p>}
        <section className="a2-offer-preview" aria-live="polite"><span>Resumo da oferta</span><strong>{validQuote ? offerHeadline(Number(count), validQuote.totalCents).title : "Confira os valores"}</strong>{validQuote && offerHeadline(Number(count), validQuote.totalCents).detail && <small>Exato: {offerHeadline(Number(count), validQuote.totalCents).detail}</small>}
          {validQuote && <dl className="a2-price-composition">{paymentComposition({ saleAmountCents: saleCents, entryCents, cashPriceCents: cashPrice, totalInstallmentsCents: validQuote.totalCents }).map(({ label, cents }) => <div key={label}><dt>{label}</dt><dd>{money(cents)}</dd></div>)}{commitment !== null && <div><dt>Comprometimento da renda</dt><dd>{commitment}%</dd></div>}</dl>}
          <small className="a2-offer-cet">CET anual informado no contrato.</small><div className="a2-installment-presets" role="group" aria-label="Simular parcelas">{[3, 6, 9, 12, 18, 24].filter((value) => value <= maxInstallments).map((value) => <button key={value} type="button" aria-pressed={Number(count) === value} onClick={() => setCount(String(value))}>{value}×</button>)}</div>
        </section>
        <label className="a2-field">Aprovação válida até<input name="valid_until" type="date" min={today} defaultValue={addDays(today, validDays)} required /><small>A loja pode concluir a venda até essa data.</small></label>
      </>}

      <label className="a2-field">{action === "approved" ? cpfOverLimit ? "Justificativa para exceder o limite (visível para a loja)" : "Observação para a loja (opcional)" : action === "rejected" ? "Motivo da recusa" : "Mensagem para a loja"}
        <textarea name="reason" rows={3} value={reason} onChange={(event) => setReason(event.target.value)} minLength={reasonRequired ? 3 : undefined} maxLength={500} required={reasonRequired} placeholder={action === "needs_information" ? "Explique o que a loja deve enviar." : reasonRequired ? "A loja verá este motivo." : "Opcional."} />
      </label>
      {action !== "approved" && <div className="a2-decision-templates" aria-label="Mensagens prontas">{(company ? COMPANY_DOCUMENT_REQUESTS : TEMPLATES[action]).map((template) => <button key={template.label} type="button" onClick={() => { setReason(template.text); if (template.docs) setDocs(template.docs); }}>{template.label}</button>)}</div>}
      {action === "needs_information" && <fieldset className="a2-requested-docs"><legend>Documentos que a loja deve reenviar</legend>{DOC_GROUPS.map(([value, label]) => <label key={value}><input type="checkbox" name="requested_documents" value={value} checked={docs.includes(value)} onChange={(event) => setDocs((current) => event.target.checked ? [...current, value] : current.filter((item) => item !== value))} />{company && value === "income" ? COMPANY_REPRESENTATION_LABEL : label}</label>)}</fieldset>}
      {action === "needs_information" && docs.length === 0 && <p className="a2-decision-hint" role="status">Marque ao menos um documento.</p>}
      {aiRequest && <button className="a2-button is-secondary" type="button" onClick={() => ask({
        title: "Pedido sugerido pela IA",
        detail: <><p>A IA sugere pedir à loja:</p><blockquote className="a2-ai-request-text">{aiRequest.text}</blockquote>
          {aiRequest.documents.length > 0 && <p>Documentos que serão marcados: <strong>{aiRequest.documents.map((value) => DOC_GROUPS.find(([key]) => key === value)?.[1] ?? value).join(", ")}</strong>.</p>}
          <p><small>É só uma sugestão: o texto vai para a mensagem e você pode editar antes de registrar. Nada é enviado agora.</small></p></>,
        label: "Usar este pedido",
        onConfirm: () => { setAction("needs_information"); setReason(aiRequest.text); setDocs(aiRequest.documents); },
      })}>Pedir o que a IA sugeriu</button>}
      {state.message && <p className="a2-alert is-danger" role="alert">{state.message}</p>}
      <button className="a2-button is-primary a2-decision-submit" type="submit" disabled={invalid || waiting || pending}>{pending ? "Salvando…" : waiting ? "Registrando em instantes…" : "Registrar decisão e abrir próxima"}</button>
      <p className="a2-decision-hint">Após confirmar, há {UNDO_MS / 1000} segundos para desfazer. Os atalhos apenas escolhem a opção.</p>
    </form>
    {waiting && <div className="a2-decision-toast" role="status"><span>Registrando {action === "approved" ? "aprovação" : action === "rejected" ? "recusa" : "pedido de ajuste"} de {customerName}…</span><div><button type="button" onClick={sendNow}>Enviar agora</button><button type="button" onClick={undo}>Desfazer</button></div></div>}
    {dialog}
    {nextHref && <Link className={`a2-button is-secondary${waiting ? " is-disabled" : ""}`} href={nextHref} aria-disabled={waiting || undefined} onClick={(event) => { if (waiting) event.preventDefault(); }}>Próxima ficha</Link>}
  </div>;
}

function ExposureNotice({ title, exposure, amount }: { title: string; exposure: Exposure; amount: number }) {
  const exceeded = exposure.open_cents + amount > exposure.limit_cents;
  return <div className={`a2-alert ${exceeded ? "is-warning" : "is-info"}`} aria-live="polite"><strong>{title}: {formatCents(exposure.limit_cents)}</strong><p>Em aberto {formatCents(exposure.open_cents)} · Esta compra {formatCents(amount)}.</p>{exceeded && <p>{title === "Limite do CPF" ? "Para aprovar acima do limite, justifique a decisão." : "Acima do teto da loja; a decisão será humana."}</p>}</div>;
}
