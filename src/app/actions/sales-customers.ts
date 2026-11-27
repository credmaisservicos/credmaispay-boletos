"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getAccessContext } from "@/lib/auth/access";
import { operatorCan } from "@/lib/operator/permissions";
import { SIMILAR_LINK_REASON } from "@/lib/operator/sales-customers-view";
import { customerComparisonHref } from "@/lib/operator/customer-similarity";

const field = (formData: FormData, key: string) => {
  const item = formData.get(key);
  return typeof item === "string" ? item.trim() : "";
};
const BACK = "/operador/cadastros-parecidos";

/** Operator with the credit permission; the database function checks the same rule again. */
async function requireCreditOperator() {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator") redirect("/acesso-negado");
  if (!operatorCan(context.membership.operator_role, "credit")) redirect(`${BACK}?erro=permissao`);
  return context;
}

/** Marks a group of similar records as different people (or puts it back in the review list). Needs migration 202611120172. */
export async function dismissSimilarCustomers(formData: FormData) {
  const context = await requireCreditOperator();
  const reason = field(formData, "reason");
  const key = field(formData, "match_key");
  const undo = field(formData, "undo") === "1";
  if (!(reason in SIMILAR_LINK_REASON) || key.length < 1 || key.length > 300) redirect(`${BACK}?erro=separar`);
  const { error } = await context.client.rpc("dismiss_similar_customers", { p_reason: reason, p_match_key: key, p_undo: undo });
  if (error) redirect(`${BACK}?erro=${error.code === "42501" ? "permissao" : "separar"}`);
  revalidatePath(BACK);
  redirect(`${BACK}?${undo ? "devolvido" : "separado"}=1`);
}

/** Registers two CPFs of a similar group as the same person, with a fixed reason; the debt of one then shows in the analysis of the other. */
export async function linkSimilarCustomers(formData: FormData) {
  const context = await requireCreditOperator();
  const cpf = field(formData, "cpf").replace(/\D/g, "");
  const other = field(formData, "other_cpf").replace(/\D/g, "");
  const reason = SIMILAR_LINK_REASON[field(formData, "reason")];
  if (cpf.length !== 11 || other.length !== 11 || cpf === other || !reason) redirect(`${BACK}?erro=vincular`);
  const [cpfA, cpfB] = cpf < other ? [cpf, other] : [other, cpf];
  const { error } = await context.client.from("cpf_identity_links").insert({ cpf_a: cpfA, cpf_b: cpfB, reason, created_by: context.user.id });
  if (error) redirect(`${BACK}?erro=${error.code === "23505" ? "vinculo-duplicado" : "vincular"}`);
  revalidatePath(BACK);
  revalidatePath("/operador/cpf/r/[ref]", "page");
  redirect(`${BACK}?vinculado=1`);
}

export async function reviewCustomerSimilarity(form: FormData) {
  const context = await requireCreditOperator();
  const group = z.uuid().safeParse(form.get("group_id"));
  const revision = z.uuid().safeParse(form.get("revision"));
  const undo = form.get("undo") === "1";
  if (!group.success || !revision.success || (!undo && form.get("confirmed") !== "on")) redirect(`${BACK}?erro=separar`);
  const { data, error } = await context.client.rpc("operator_review_customer_similarity", { p_group_id: group.data, p_revision: revision.data, p_undo: undo });
  if (error || data !== true) redirect(`${BACK}?erro=separar`);
  revalidatePath(BACK);
  redirect(`${BACK}?${undo ? "devolvido" : "separado"}=1`);
}

export async function linkCustomerSimilarity(form: FormData) {
  const context = await requireCreditOperator();
  const group = z.uuid().safeParse(form.get("group_id"));
  const customer = z.uuid().safeParse(form.get("customer_id"));
  const other = z.uuid().safeParse(form.get("other_customer_id"));
  if (!group.success || !customer.success || !other.success || customer.data === other.data || form.get("confirmed") !== "on") {
    redirect(`${BACK}?erro=vincular`);
  }
  const href = customerComparisonHref(group.data);
  const { data, error } = await context.client.rpc("operator_link_customer_similarity", {
    p_group_id: group.data, p_customer_id: customer.data, p_other_customer_id: other.data,
  });
  if (error || data !== true) redirect(`${href}&erro=${error?.code === "23505" ? "vinculo-duplicado" : "vincular"}`);
  revalidatePath(BACK);
  revalidatePath("/operador/cpf/r/[ref]", "page");
  redirect(`${href}&vinculado=1`);
}
