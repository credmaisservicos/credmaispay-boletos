export const EXPENSE_CATEGORIES = { administrativo: "Administrativo", pessoal: "Pessoal", tecnologia: "Tecnologia", comercial: "Comercial", tributos: "Tributos", outras_tarifas: "Outras tarifas (exceto Asaas)", outros: "Outros" } as const;
export const EXPENSE_STATUSES = { planned: "Prevista", paid: "Paga", cancelled: "Cancelada" } as const;
export const PROSPECT_STAGES = { new: "Novo contato", contacted: "Em contato", negotiating: "Em negociação", forwarded: "Encaminhado ao cadastro", closed: "Encerrado", lost: "Perdido" } as const;
export type OperatorExpense = { id: string; competence: string; category: keyof typeof EXPENSE_CATEGORIES; description: string; amount_cents: number; status: keyof typeof EXPENSE_STATUSES };
export type OperatorProspect = { id: string; name: string; contact: string; owner_id: string; stage: keyof typeof PROSPECT_STAGES; next_contact_on: string | null; notes: string };

export function operatorValidDate(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && value.slice(0, 4) !== "0000" && Number.isFinite(Date.parse(`${value}T12:00:00Z`)) && new Date(`${value}T12:00:00Z`).toISOString().slice(0, 10) === value;
}
export function operatorMonthRange(month: string) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || month.startsWith("0000")) return null;
  const from = `${month}-01`;
  const date = new Date(`${from}T12:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + 1, 0);
  return { from, to: date.toISOString().slice(0, 10) };
}
export function operatorCostTotals(gross: number, fees: number, expenses: { amount_cents: number; status: string }[]) {
  const safe = (value: number) => { if (!Number.isSafeInteger(value)) throw new Error("Valor fora do intervalo seguro."); return value; };
  let paid = 0, planned = 0;
  for (const expense of expenses) {
    const cents = safe(Number(expense.amount_cents));
    if (cents < 0) throw new Error("Despesa inválida.");
    if (expense.status === "paid") paid = safe(paid + cents);
    if (expense.status === "planned") planned = safe(planned + cents);
  }
  if (fees < 0) throw new Error("Tarifa inválida.");
  return { paid, planned, fees: safe(fees), result: safe(safe(safe(gross) - paid) - fees) };
}
