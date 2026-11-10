"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireOperatorPermission } from "@/lib/operator/context";
import { isPreviewMode } from "@/lib/preview/client";
import { parseMoneyCents } from "@/lib/ui/money";
import { EXPENSE_CATEGORIES, EXPENSE_STATUSES, PROSPECT_STAGES, operatorMonthRange, operatorValidDate } from "@/lib/operator-modules";

const field = (form: FormData, key: string) => String(form.get(key) ?? "").trim();
export async function saveOperatorExpense(form: FormData) {
  const { client } = await requireOperatorPermission("finance");
  const path = "/operador/custos";
  const month = field(form, "month"), range = operatorMonthRange(month);
  const id = field(form, "id"), category = field(form, "category"), description = field(form, "description"), status = field(form, "status"), cents = parseMoneyCents(field(form, "amount"));
  if (!range || (id && !z.uuid().safeParse(id).success) || !Object.hasOwn(EXPENSE_CATEGORIES, category) || !Object.hasOwn(EXPENSE_STATUSES, status) || description.length < 3 || description.length > 300 || !Number.isSafeInteger(cents) || cents <= 0 || cents > 99999999999) redirect(`${path}?${range ? `mes=${month}&` : ""}erro=dados`);
  if (await isPreviewMode()) redirect(`${path}?erro=preview`);
  const { error } = await client.rpc("save_operator_expense", { p_id: id || null, p_month: range.from, p_category: category, p_description: description, p_amount: cents, p_status: status });
  if (error) redirect(`${path}?mes=${month}&erro=salvar`);
  revalidatePath(path); revalidatePath("/operador/tesouraria");
  redirect(`${path}?mes=${month}&salvo=1`);
}
export async function saveOperatorProspect(form: FormData) {
  const { client } = await requireOperatorPermission("admin");
  const path = "/operador/prospeccao";
  const id = field(form, "id"), name = field(form, "name"), contact = field(form, "contact"), owner = field(form, "owner_id"), stage = field(form, "stage"), next = field(form, "next_contact_on"), notes = field(form, "notes");
  if ((id && !z.uuid().safeParse(id).success) || !z.uuid().safeParse(owner).success || name.length < 2 || name.length > 120 || contact.length < 3 || contact.length > 200 || !Object.hasOwn(PROSPECT_STAGES, stage) || (next && !operatorValidDate(next)) || notes.length > 2000) redirect(`${path}?erro=dados`);
  if (await isPreviewMode()) redirect(`${path}?erro=preview`);
  const { error } = await client.rpc("save_operator_prospect", { p_id: id || null, p_name: name, p_contact: contact, p_owner: owner, p_stage: stage, p_next: next || null, p_notes: notes });
  if (error) redirect(`${path}?erro=salvar`);
  revalidatePath(path);
  redirect(`${path}?salvo=1`);
}
