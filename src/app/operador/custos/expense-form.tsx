"use client";

import { useActionState } from "react";
import { unstable_rethrow } from "next/navigation";
import { PendingSubmit } from "@/components/pending-submit";
import { saveOperatorExpense, type OperatorModuleFormState } from "@/app/actions/operator-modules";
import { EXPENSE_CATEGORIES, EXPENSE_STATUSES, type OperatorExpense } from "@/lib/operator-modules";
import { commercialHiddenParams } from "@/lib/commercial-reporting";

export function ExpenseForm({ month, expense, returnParams = {} }: { month: string; expense?: OperatorExpense; returnParams?: Record<string, string | undefined> }) {
  const [state, action] = useActionState<OperatorModuleFormState, FormData>(async (previous, data) => {
    const values = Object.fromEntries(["id","month","category","description","amount","status"].map(name => [name, String(data.get(name) ?? "")]));
    try { return await saveOperatorExpense(previous, data); }
    catch (error) {
      unstable_rethrow(error);
      return { values, message: "Não foi possível confirmar o envio. Seus campos foram preservados. Confira a lista antes de tentar novamente." };
    }
  }, {});
  return <form action={action} className="decision-form" key={JSON.stringify(state.values ?? {})}>
    {state.message && <p className="form-error" role="alert">{state.message}</p>}
    {commercialHiddenParams(returnParams, []).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
    <input type="hidden" name="id" value={expense?.id ?? ""} />
    <label>Competência<input type="month" name="month" defaultValue={state.values?.month ?? expense?.competence.slice(0, 7) ?? month} required /></label>
    <label>Categoria<select name="category" defaultValue={state.values?.category ?? expense?.category ?? "administrativo"}>{Object.entries(EXPENSE_CATEGORIES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
    <label>Descrição<input name="description" defaultValue={state.values?.description ?? expense?.description} required minLength={3} maxLength={300} /></label>
    <label>Valor (R$)<input name="amount" inputMode="decimal" defaultValue={state.values?.amount ?? (expense ? (Number(expense.amount_cents) / 100).toFixed(2).replace(".", ",") : "")} placeholder="0,00" required /></label>
    <label>Situação<select name="status" defaultValue={state.values?.status ?? expense?.status ?? "planned"}>{Object.entries(EXPENSE_STATUSES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
    <PendingSubmit className="button-primary">{expense ? "Salvar alterações" : "Registrar despesa"}</PendingSubmit>
    <p className="form-microcopy">Registro interno. Não paga contas nem desconta valores da loja. Tarifas Asaas de recebimentos e transferências entram automaticamente no resumo; não as registre novamente.</p>
  </form>;
}

/** A planned expense becomes paid after the operator confirms an external payment. */
export function MarkPaidForm({ expense, returnParams = {} }: { expense: OperatorExpense; returnParams?: Record<string, string | undefined> }) {
  const [state, action] = useActionState<OperatorModuleFormState, FormData>(async (previous, data) => {
    try { return await saveOperatorExpense(previous, data); }
    catch (error) {
      unstable_rethrow(error);
      return { message: "Não foi possível confirmar o envio. Confira a lista antes de tentar novamente." };
    }
  }, {});
  return <form action={action} className="decision-form">
    {state.message && <p className="form-error" role="alert">{state.message}</p>}
    {commercialHiddenParams(returnParams, []).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
    <input type="hidden" name="id" value={expense.id} />
    <input type="hidden" name="month" value={expense.competence.slice(0, 7)} />
    <input type="hidden" name="category" value={expense.category} />
    <input type="hidden" name="description" value={expense.description} />
    <input type="hidden" name="amount" value={(Number(expense.amount_cents) / 100).toFixed(2).replace(".", ",")} />
    <input type="hidden" name="status" value="paid" />
    <label className="cancel-confirm"><input type="checkbox" required /> Confirmei o pagamento fora do painel.</label>
    <PendingSubmit className="ob-btn" pendingLabel="Registrando…">Registrar como paga</PendingSubmit>
  </form>;
}
