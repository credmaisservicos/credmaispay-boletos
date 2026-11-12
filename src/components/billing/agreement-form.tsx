"use client";

import { useActionState, useState } from "react";
import { ModalAction } from "@/components/modal-action";
import { Handshake } from "lucide-react";
import { createAgreement, type AgreementState } from "@/app/actions/agreements";
import { lateChargesCents, type CollectionPolicy } from "@/lib/billing/late-charges";

type OpenInstallment = { id: string; number: number; dueOn: string; amountCents: number };
const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const day = (value: string) => new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC" }).format(new Date(`${value}T12:00:00Z`));

/**
 * Operator renegotiation form with a live preview. The preview uses the same formula as the
 * database, which recomputes everything when the agreement is created (the decision is human).
 */
export function AgreementForm({ saleId, applicationId, installments, policy, today, maxFirstDue }: {
  saleId: string; applicationId: string; installments: OpenInstallment[]; policy: CollectionPolicy; today: string; maxFirstDue: string;
}) {
  const [state, action, pending] = useActionState<AgreementState, FormData>(createAgreement, {});
  const overdue = installments.filter((item) => item.dueOn < today).map((item) => item.id);
  const [selected, setSelected] = useState<string[]>(overdue.length ? overdue : installments.map((item) => item.id));
  const [discount, setDiscount] = useState("0");
  const [entry, setEntry] = useState("");
  const [count, setCount] = useState("3");

  const chosen = installments.filter((item) => selected.includes(item.id));
  const original = chosen.reduce((sum, item) => sum + item.amountCents, 0);
  const late = chosen.reduce((sum, item) => sum + lateChargesCents(item.amountCents, item.dueOn, today, policy), 0);
  const discountBps = Math.min(10000, Math.max(0, Math.round(Number(discount.replace(",", ".")) * 100) || 0));
  const discountCents = Math.round(late * discountBps / 10000);
  const total = original + late - discountCents;
  const entryCents = Math.round(Number((entry || "0").replace(",", ".")) * 100) || 0;
  const parts = Math.max(1, Number(count) || 1);
  const part = Math.floor(Math.max(0, total - entryCents) / parts);

  return <ModalAction label={<><Handshake size={13} className="mr-1 inline" />Renegociar parcelas (acordo)</>} title="Renegociar parcelas (acordo)" wide>
    <form action={action} className="boleto-form">
      <input type="hidden" name="sale_id" value={saleId} />
      <input type="hidden" name="application_id" value={applicationId} />
      <fieldset className="grid gap-1"><legend className="form-microcopy">Parcelas incluídas</legend>
        {installments.map((item) => <label key={item.id} className="cancel-confirm"><input type="checkbox" name="installment_ids" value={item.id} checked={selected.includes(item.id)} onChange={(event) => setSelected((current) => event.target.checked ? [...current, item.id] : current.filter((id) => id !== item.id))} /> Parcela {item.number} · {day(item.dueOn)} · {money.format(item.amountCents / 100)}{item.dueOn < today ? " · vencida" : ""}</label>)}
      </fieldset>
      <label>Desconto nos encargos (%)<input name="discount_percent" inputMode="decimal" value={discount} onChange={(event) => setDiscount(event.target.value)} pattern="\d{1,3}([.,]\d{1,2})?" /></label>
      <label>Entrada do acordo (R$, opcional, vence hoje)<input name="entry" inputMode="decimal" value={entry} onChange={(event) => setEntry(event.target.value)} pattern="\d{1,9}([.,]\d{1,2})?" /></label>
      <label>Parcelas do acordo<select name="installment_count" value={count} onChange={(event) => setCount(event.target.value)}>{Array.from({ length: 24 }, (_, index) => <option key={index + 1} value={index + 1}>{index + 1}x mensal</option>)}</select></label>
      <label>Vencimento da 1ª parcela<input name="first_due_on" type="date" min={today} max={maxFirstDue} defaultValue={maxFirstDue > today ? new Date(Date.parse(`${today}T12:00:00Z`) + 30 * 86_400_000).toISOString().slice(0, 10) : today} required /></label>
      <label>Observação<input name="note" maxLength={300} placeholder="Ex.: acordo combinado por telefone" /></label>
      <div className="quote-card !m-0" aria-live="polite">
        <small>Prévia do acordo</small>
        <dl>
          <div><dt>Parcelas originais</dt><dd>{money.format(original / 100)}</dd></div>
          <div><dt>Multa e juros até hoje</dt><dd>{money.format(late / 100)}</dd></div>
          {discountCents > 0 && <div><dt>Desconto nos encargos</dt><dd>− {money.format(discountCents / 100)}</dd></div>}
          <div><dt>Total do acordo</dt><dd>{money.format(total / 100)}</dd></div>
          {entryCents > 0 && <div><dt>Entrada</dt><dd>{money.format(entryCents / 100)}</dd></div>}
          <div><dt>Parcelas</dt><dd>{parts} × {money.format(part / 100)}{(total - entryCents) % parts ? " (+ centavos nas primeiras)" : ""}</dd></div>
        </dl>
        <p>A loja continua recebendo a mesma parte que receberia dessas parcelas, à medida que o acordo for pago. Desconto e encargos são da CredMaisPay.</p>
      </div>
      {state.message && <p className="decision-error" role="alert">{state.message}</p>}
      <label className="cancel-confirm"><input type="checkbox" required /> Confirmo o acordo com o cliente</label>
      <input type="hidden" name="preview_total" value={total} /><input type="hidden" name="preview_part" value={part} />
      <div className="inline-actions">
        <button className="button-primary !min-h-9" type="submit" disabled={pending || chosen.length === 0 || entryCents >= total}>{pending ? "Criando…" : "Criar acordo"}</button>
        <button className="button-secondary !min-h-9" type="submit" name="mode" value="proposta" disabled={pending || chosen.length === 0 || entryCents >= total} title="O cliente recebe a proposta no app e por mensagem; ao aceitar, você confirma e o acordo é criado">Enviar como proposta ao cliente</button>
      </div>
    </form>
  </ModalAction>;
}
