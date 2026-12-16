"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef, useState } from "react";
import { emitAsaasBoleto } from "@/app/actions/asaas";
import { correctBoleto } from "@/app/actions/financial-management";
import type { FinancialState } from "@/app/actions/financial-management";
import { registerInstallmentBoleto } from "@/app/actions/applications";
import { markInstallmentPaid } from "@/app/actions/payments";
import { reverseManualPayment } from "@/app/actions/payment-reversal";
import { deleteOperatorListFilter, saveOperatorListFilter } from "@/app/actions/operator-saved-filters";
import { MANUAL_PAYMENT_METHODS } from "@/lib/billing/manual-payment-methods";
import { operatorListFilterHref, operatorListFilterTitle } from "@/lib/operator/saved-list-filters";
import { AdminAlert } from "@/components/operator/admin-ui";
import { AdminSubmit } from "@/components/operator/admin-form-controls";

export function BillingSavedFilters({ current, saved, storeNames, feedback, searching }: {
  current: string; saved: { data: { id: string; query: string }[] | null; error: unknown };
  storeNames: ReadonlyMap<string, string>; feedback?: string; searching: boolean;
}) {
  const presets = saved.data ?? [];
  const canSave = Boolean(current) && presets.length < 10 && !presets.some((item) => item.query === current);
  if (!presets.length && !canSave && !feedback && !saved.error) return null;
  return <div className="a2-billing-saved" aria-label="Filtros salvos">
    {Boolean(saved.error) && <AdminAlert tone="danger">Não foi possível carregar os filtros salvos.</AdminAlert>}
    {feedback === "erro" && <AdminAlert tone="danger">Não foi possível salvar ou remover o filtro. O limite é de 10 filtros.</AdminAlert>}
    {(feedback === "salvo" || feedback === "removido") && <AdminAlert tone="success">{feedback === "salvo" ? "Filtro salvo." : "Filtro removido."}</AdminAlert>}
    {presets.map(({ id, query }) => { const title = operatorListFilterTitle("cobrancas", query, storeNames) || "Filtro salvo"; return <span key={id}>
      <Link href={operatorListFilterHref("cobrancas", query)} aria-current={query === current ? "true" : undefined}>{title}</Link>
      <form action={deleteOperatorListFilter}><input type="hidden" name="scope" value="cobrancas" /><input type="hidden" name="id" value={id} /><input type="hidden" name="query" value={current} /><AdminSubmit aria-label={`Remover filtro ${title}`} title="Remover filtro" pendingLabel="…">×</AdminSubmit></form>
    </span>; })}
    {canSave && <form action={saveOperatorListFilter}><input type="hidden" name="scope" value="cobrancas" /><input type="hidden" name="query" value={current} /><AdminSubmit>Salvar filtro atual</AdminSubmit></form>}
    {searching && canSave && <small>A busca por texto não é incluída no filtro salvo.</small>}
  </div>;
}

export function IssueInstallmentBoleto({ id }: { id: string }) {
  const [state, action, pending] = useActionState<FinancialState, FormData>(emitAsaasBoleto, {});
  return <details className="a2-billing-action"><summary className="a2-button">Emitir pelo Asaas</summary><form action={action}>
    <input type="hidden" name="kind" value="installment" /><input type="hidden" name="id" value={id} />
    <p>Emite uma cobrança real pelo valor e vencimento desta parcela. As tarifas são da CredMaisPay.</p>
    <label><input type="checkbox" name="confirm" value="yes" required disabled={pending} /> Conferi os dados e confirmo a emissão.</label>
    {state.error && <AdminAlert tone="danger">{state.error}</AdminAlert>}{state.success && <AdminAlert tone="success">{state.success}</AdminAlert>}
    <AdminSubmit disabled={Boolean(state.success)} pendingLabel="Emitindo boleto…">Emitir boleto</AdminSubmit>
  </form></details>;
}
export function RegisterManualBoleto({ id, returnTo }: { id: string; returnTo: string }) {
  return <details className="a2-billing-action"><summary className="a2-button">Registrar boleto externo</summary><form action={registerInstallmentBoleto}>
    <input type="hidden" name="installment_id" value={id} /><input type="hidden" name="return_to" value={returnTo} />
    <label>Link HTTPS do boleto<input name="boleto_url" type="url" pattern="https://.*" maxLength={2048} required /></label>
    <label>Linha digitável (opcional)<input name="digitable_line" maxLength={120} inputMode="numeric" /></label>
    <AdminSubmit className="is-primary">Salvar boleto</AdminSubmit>
  </form></details>;
}

export function CorrectInstallmentBoleto({ id, url, line }: { id: string; url: string; line: string | null }) {
  const formRef = useRef<HTMLFormElement>(null);
  const submitted = useRef<FormData | null>(null);
  const [state, dispatch, pending] = useActionState<FinancialState, FormData>(async (previous, data) => {
    submitted.current = data;
    return correctBoleto(previous, data);
  }, {});
  useEffect(() => {
    if (pending || !state.error || !submitted.current || !formRef.current) return;
    for (const [name, value] of submitted.current.entries()) {
      const field = formRef.current.elements.namedItem(name);
      if (field instanceof HTMLInputElement && field.type !== "hidden" && typeof value === "string") {
        if (field.type === "checkbox") field.checked = true;
        else field.value = value;
      } else if ((field instanceof HTMLSelectElement || field instanceof HTMLTextAreaElement) && typeof value === "string") field.value = value;
    }
  }, [pending, state]);
  return <details className="a2-billing-action"><summary className="a2-button">Corrigir boleto</summary><form ref={formRef} action={dispatch}>
    <input type="hidden" name="kind" value="installment" /><input type="hidden" name="id" value={id} /><input type="hidden" name="previous_url" value={url} /><input type="hidden" name="previous_line" value={line ?? ""} />
    <p>Altera somente o cadastro local. O boleto anterior continua válido no banco até ser cancelado ou substituído. A mudança fica na auditoria.</p>
    <label>Link HTTPS<input name="boleto_url" type="url" pattern="https://.*" maxLength={2048} required defaultValue={url} disabled={pending} /></label>
    <label>Linha digitável<input name="digitable_line" maxLength={120} defaultValue={line ?? ""} disabled={pending} /></label>
    <label>Motivo<input name="reason" minLength={3} maxLength={300} required disabled={pending} /></label>
    <label><input type="checkbox" name="confirm" value="yes" required disabled={pending} /> Conferi a cobrança no banco e confirmo a correção local.</label>
    {state.error && <AdminAlert tone="danger">{state.error}</AdminAlert>}{state.success && <AdminAlert tone="success">{state.success}</AdminAlert>}
    <AdminSubmit disabled={pending || Boolean(state.success)}>Salvar correção</AdminSubmit>
  </form></details>;
}

export function RecordInstallmentPayment({ id, returnTo, today, title }: { id: string; returnTo: string; today: string; title: string }) {
  const [method, setMethod] = useState("");
  const [customAmount, setCustomAmount] = useState(false);
  return <details className="a2-billing-action"><summary className="a2-button">Dar baixa manual</summary><form action={markInstallmentPaid}>
    <input type="hidden" name="installment_id" value={id} /><input type="hidden" name="return_to" value={returnTo} /><p>{title}</p>
    <fieldset><legend>Como o cliente pagou?</legend><div className="a2-billing-methods">{MANUAL_PAYMENT_METHODS.map((item) => <label key={item.key}><input type="radio" name="method" value={item.key} required checked={method === item.key} onChange={() => setMethod(item.key)} /><span><strong>{item.label}</strong><small>{item.hint}</small></span></label>)}</div></fieldset>
    <label>Data do pagamento<input name="paid_on" type="date" max={today} defaultValue={today} required /></label>
    <fieldset><legend>Valor recebido</legend><label><input type="radio" name="amount_mode" checked={!customAmount} onChange={() => setCustomAmount(false)} /> Valor da parcela + multa e juros calculados até hoje</label><label><input type="radio" name="amount_mode" checked={customAmount} onChange={() => setCustomAmount(true)} /> Outro valor</label>{customAmount && <input name="received" inputMode="decimal" pattern="\d{1,9}([.,]\d{1,2})?" placeholder="Ex.: 350,00" required aria-label="Valor recebido em reais" />}</fieldset>
    <label>Motivo da baixa manual<input name="reason" minLength={3} maxLength={110} required /></label><label>Referência do comprovante<input name="evidence" minLength={3} maxLength={130} required /></label>
    <p>A baixa cancela lembretes pendentes e o boleto aberto no Asaas. Encargos ficam com a CredMaisPay; o repasse da loja não muda.</p>
    <label><input type="checkbox" required /> Confirmo que o valor entrou na conta</label><AdminSubmit className="is-primary" pendingLabel="Registrando pagamento…">Confirmar baixa</AdminSubmit>
  </form></details>;
}

export function ReverseInstallmentPayment({ id, returnTo }: { id: string; returnTo: string }) {
  return <details className="a2-billing-action is-danger"><summary className="a2-button">Desfazer baixa manual</summary><form action={reverseManualPayment}>
    <input type="hidden" name="installment_id" value={id} /><input type="hidden" name="return_to" value={returnTo} />
    <p>Só pode desfazer uma baixa manual enquanto o repasse não foi enviado. Confira no banco se o cliente não pagou o boleto ou Pix. A ação fica na auditoria.</p>
    <label>Motivo<input name="reason" required minLength={3} maxLength={300} /></label><label><input type="checkbox" required /> Confirmo que o pagamento não entrou.</label>
    <AdminSubmit>Desfazer baixa</AdminSubmit>
  </form></details>;
}
