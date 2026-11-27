"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireStoreCan } from "@/lib/store/context";
import { readGoalMonth } from "@/lib/store/unit-goals";
import { todayInBrazil } from "@/lib/ui/labels";
import { parseMoneyCents } from "@/lib/ui/money";

export type UnitGoalState = { error?: string; values?: { sales: string; approval: string } };
const text = (form: FormData, key: string) => {
  const value = form.get(key);
  return typeof value === "string" ? value.trim() : "";
};
const optional = (raw: string) => raw === "" ? null : parseMoneyCents(raw);
const expected = (raw: string) => raw === "" ? null : /^\d+$/.test(raw) ? Number(raw) : NaN;

export async function saveUnitGoals(_state: UnitGoalState, form: FormData): Promise<UnitGoalState> {
  const { client, membership, storeId } = await requireStoreCan("financeiro_ler");
  const values = { sales: text(form, "sales").slice(0, 20), approval: text(form, "approval").slice(0, 20) };
  if (membership.role !== "store_admin" || text(form, "store_id") !== storeId) return { values, error: "Abra a unidade em que você é responsável para editar as metas." };
  const period = readGoalMonth(text(form, "month"), todayInBrazil());
  if (!period.valid || period.month < period.current) return { values, error: "Escolha o mês atual ou uma competência futura para editar." };
  const sales = optional(text(form, "sales")), approval = optional(text(form, "approval"));
  const expectedSales = expected(text(form, "expected_sales")), expectedApproval = expected(text(form, "expected_approval"));
  if ((sales !== null && (!Number.isSafeInteger(sales) || sales <= 0))
    || (approval !== null && (!Number.isSafeInteger(approval) || approval < 0 || approval > 10000))) {
    return { values, error: "Informe um valor de venda maior que zero e uma taxa entre 0% e 100%, ou deixe o campo em branco." };
  }
  if ([expectedSales, expectedApproval].some(value => value !== null && !Number.isSafeInteger(value))) return { values, error: "Atualize a página para conferir as metas atuais." };
  try {
    const { data, error } = await client.rpc("save_store_unit_goals", { p_store: storeId, p_month: period.day,
      p_sales_cents: sales, p_approval_bps: approval, p_expected_sales_cents: expectedSales, p_expected_approval_bps: expectedApproval });
    if (error?.code === "P4092") return { values, error: "As metas mudaram. Atualize a página e confira os valores antes de tentar de novo." };
    if (error || data !== true) return { values, error: "Não foi possível confirmar o salvamento. Confira os valores ou tente novamente." };
  } catch { return { values, error: "A conexão falhou. Confira as metas e tente novamente." }; }
  revalidatePath("/loja/financeiro/metas");
  revalidatePath("/loja/desempenho");
  revalidatePath("/loja");
  redirect(`/loja/financeiro/metas?mes=${period.month}&salvo=1`);
}
