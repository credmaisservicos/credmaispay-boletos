"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getAccessContext } from "@/lib/auth/access";
import { operatorCan } from "@/lib/operator/permissions";
import { parseMoneyCents } from "@/lib/ui/money";

const field = (formData: FormData, key: string) => { const value = formData.get(key); return typeof value === "string" ? value.trim() : ""; };
const withParam = (path: string, param: string) => `${path}${path.includes("?") ? "&" : "?"}${param}`;
const back = (formData: FormData) => { const value = field(formData, "return_to"); return /^\/operador\/[A-Za-z0-9_/?=&%.-]*$/.test(value) ? value : "/operador/pre-aprovados"; };

/** Credit operator only; the database functions re-check the same rule. */
async function creditOperator() {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator") redirect("/acesso-negado");
  if (!operatorCan(context.membership.operator_role ?? "admin", "credit")) redirect("/acesso-negado");
  return context;
}

/** Grants (or replaces) the pre-approved offer of a CPF. An offer only: every purchase still goes to human analysis. */
export async function grantPreapproval(formData: FormData) {
  const context = await creditOperator();
  const to = back(formData);
  const cents = parseMoneyCents(field(formData, "amount"));
  const installments = field(formData, "max_installments");
  const until = field(formData, "valid_until");
  if (!Number.isSafeInteger(cents) || !/^\d{4}-\d{2}-\d{2}$/.test(until) || (installments && !/^\d{1,2}$/.test(installments))) redirect(withParam(to, "erro=preaprovado"));
  const { error } = await context.client.rpc("grant_cpf_preapproval", {
    p_cpf: field(formData, "cpf"), p_amount_cents: cents, p_max_installments: installments ? Number(installments) : null,
    p_valid_until: until, p_note: field(formData, "note").slice(0, 300),
  });
  if (error) redirect(withParam(to, "erro=preaprovado"));
  revalidatePath(to.split("?")[0]);
  redirect(withParam(to, "preaprovado=1"));
}

export async function revokePreapproval(formData: FormData) {
  const context = await creditOperator();
  const to = back(formData);
  const id = z.uuid().safeParse(field(formData, "id"));
  if (!id.success) redirect(withParam(to, "erro=preaprovado"));
  const { error } = await context.client.rpc("revoke_cpf_preapproval", { p_id: id.data });
  if (error) redirect(withParam(to, "erro=preaprovado"));
  revalidatePath(to.split("?")[0]);
  redirect(withParam(to, "preaprovado=revogado"));
}
