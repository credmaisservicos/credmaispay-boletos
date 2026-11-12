"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireOperatorPermission } from "@/lib/operator/context";
import { isPreviewMode } from "@/lib/preview/client";
import { parseMoneyCents } from "@/lib/ui/money";
import { EXPENSE_CATEGORIES, EXPENSE_STATUSES, PROSPECT_STAGES, operatorMonthRange, operatorValidDate, prospectSnoozeDate } from "@/lib/operator-modules";
import { todayInBrazil } from "@/lib/ui/labels";
import { commercialHiddenParams, commercialParams } from "@/lib/commercial-reporting";

export type OperatorModuleFormState = { message?: string; values?: Record<string, string> };

const field = (form: FormData, key: string) => String(form.get(key) ?? "").trim();
export async function saveOperatorExpense(_previous: OperatorModuleFormState, form: FormData): Promise<OperatorModuleFormState> {
  const { client } = await requireOperatorPermission("finance");
  const values = Object.fromEntries(["id", "month", "category", "description", "amount", "status"].map(key => [key, String(form.get(key) ?? "")]));
  const path = "/operador/custos";
  const month = field(form, "month"), range = operatorMonthRange(month);
  const id = field(form, "id"), category = field(form, "category"), description = field(form, "description"), status = field(form, "status"), cents = parseMoneyCents(field(form, "amount"));
  if (!range || (id && !z.uuid().safeParse(id).success) || !Object.hasOwn(EXPENSE_CATEGORIES, category) || !Object.hasOwn(EXPENSE_STATUSES, status) || description.length < 3 || description.length > 300 || !Number.isSafeInteger(cents) || cents <= 0 || cents > 99999999999) return { values, message: "Confira a competência, categoria, descrição e valor da despesa." };
  if (await isPreviewMode()) return { values, message: "Pré-visualização: registros não são gravados." };
  const { error } = await client.rpc("save_operator_expense", { p_id: id || null, p_month: range.from, p_category: category, p_description: description, p_amount: cents, p_status: status });
  if (error) return { values, message: "Não foi possível salvar a despesa. Os dados foram mantidos; tente novamente." };
  revalidatePath(path); revalidatePath("/operador/tesouraria");
  const query = new URLSearchParams(commercialHiddenParams(commercialParams(Object.fromEntries(form)), []));
  query.set("mes", month); query.set("salvo", "1");
  redirect(`${path}?${query}`);
}
export async function saveOperatorProspect(_previous: OperatorModuleFormState, form: FormData): Promise<OperatorModuleFormState> {
  const { client } = await requireOperatorPermission("admin");
  const values = Object.fromEntries(["id", "name", "contact", "owner_id", "stage", "next_contact_on", "notes"].map(key => [key, String(form.get(key) ?? "")]));
  const path = "/operador/prospeccao";
  const id = field(form, "id"), name = field(form, "name"), contact = field(form, "contact"), owner = field(form, "owner_id"), stage = field(form, "stage"), next = field(form, "next_contact_on"), notes = field(form, "notes");
  if ((id && !z.uuid().safeParse(id).success) || !z.uuid().safeParse(owner).success || name.length < 2 || name.length > 120 || contact.length < 3 || contact.length > 200 || !Object.hasOwn(PROSPECT_STAGES, stage) || (next && !operatorValidDate(next)) || notes.length > 2000) return { values, message: "Confira nome comercial, contato, responsável e data válida." };
  if (await isPreviewMode()) return { values, message: "Pré-visualização: contatos não são gravados." };
  const { error } = await client.rpc("save_operator_prospect", { p_id: id || null, p_name: name, p_contact: contact, p_owner: owner, p_stage: stage, p_next: next || null, p_notes: notes });
  if (error) return { values, message: "Não foi possível salvar. Se o responsável perdeu o acesso, escolha outro administrador ativo." };
  revalidatePath(path);
  const query = new URLSearchParams(commercialHiddenParams(commercialParams(Object.fromEntries(form)), []));
  query.set("salvo", "1");
  redirect(`${path}?${query}`);
}

/** One-click move of a prospect on the board: change the stage or postpone the next contact (1, 3 or 7 days). The rest of the record is kept. */
export async function moveOperatorProspect(form: FormData) {
  const { client } = await requireOperatorPermission("admin");
  const path = "/operador/prospeccao";
  const back = new URLSearchParams(commercialHiddenParams(commercialParams(Object.fromEntries(form)), ["editar"]));
  const go = (key: string, value: string): never => { back.set(key, value); redirect(`${path}?${back}`); };
  const id = field(form, "id"), stage = field(form, "stage"), snooze = Number(field(form, "snooze_days"));
  if (!z.uuid().safeParse(id).success || (stage ? !Object.hasOwn(PROSPECT_STAGES, stage) : prospectSnoozeDate(todayInBrazil(), snooze) === null)) return go("erro", "dados");
  if (await isPreviewMode()) return go("erro", "preview");
  const { data: current } = await client.from("operator_prospects").select("id,name,contact,owner_id,stage,next_contact_on,notes").eq("id", id).maybeSingle();
  if (!current) return go("erro", "salvar");
  const { error } = await client.rpc("save_operator_prospect", {
    p_id: id, p_name: current.name, p_contact: current.contact, p_owner: current.owner_id, p_stage: stage || current.stage,
    p_next: stage ? current.next_contact_on : prospectSnoozeDate(todayInBrazil(), snooze), p_notes: current.notes ?? "",
  });
  if (error) return go("erro", "salvar");
  revalidatePath(path);
  return go("salvo", "1");
}
