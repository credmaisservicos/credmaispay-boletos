import { PendingSubmit } from "@/components/pending-submit";
import { saveOperatorExpense } from "@/app/actions/operator-modules";
import { EXPENSE_CATEGORIES, EXPENSE_STATUSES, type OperatorExpense } from "@/lib/operator-modules";

export function ExpenseForm({ month, expense }: { month: string; expense?: OperatorExpense }) {
  return <form action={saveOperatorExpense} className="decision-form">
    <input type="hidden" name="id" value={expense?.id ?? ""} />
    <label>Competência<input type="month" name="month" defaultValue={expense?.competence.slice(0, 7) ?? month} required /></label>
    <label>Categoria<select name="category" defaultValue={expense?.category ?? "administrativo"}>{Object.entries(EXPENSE_CATEGORIES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
    <label>Descrição<input name="description" defaultValue={expense?.description} required minLength={3} maxLength={300} /></label>
    <label>Valor (R$)<input name="amount" inputMode="decimal" defaultValue={expense ? (Number(expense.amount_cents) / 100).toFixed(2).replace(".", ",") : ""} placeholder="0,00" required /></label>
    <label>Situação<select name="status" defaultValue={expense?.status ?? "planned"}>{Object.entries(EXPENSE_STATUSES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
    <PendingSubmit className="button-primary">{expense ? "Salvar alterações" : "Registrar despesa"}</PendingSubmit>
    <p className="form-microcopy">Registro interno. Não paga contas nem desconta valores da loja. Tarifas Asaas de recebimentos e transferências entram automaticamente no resumo; não as registre novamente.</p>
  </form>;
}
