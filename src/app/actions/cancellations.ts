"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getAccessContext } from "@/lib/auth/access";
import { storeCan } from "@/lib/store/permissions";

const field = (formData: FormData, key: string) => {
  const item = formData.get(key);
  return typeof item === "string" ? item.trim() : "";
};
const reasonSchema = z.string().min(3).max(300);
/** Standard reason (select) plus optional details, or the free-text reason of the older forms. */
const reasonOf =(formData: FormData) => {
  const choice = field(formData, "reason_choice"), note = field(formData, "reason_note").slice(0, 200);
  return choice ? (note ? `${choice}: ${note}` : choice) : field(formData, "reason");
};

/** Store (own store) or operator cancels a proposal before the sale. */
export async function cancelApplication(formData: FormData) {
  const context = await getAccessContext();
  const role = context?.membership?.role;
  if (!context?.membership?.active || !role) redirect("/acesso-negado");
  if (role !== "operator" && !(storeCan(context.membership, "vender") && storeCan(context.membership, "vendas_sensiveis"))) redirect("/acesso-negado");
  const id = z.uuid().safeParse(field(formData, "application_id"));
  if (!id.success) redirect(role === "operator" ? "/operador/solicitacoes" : "/loja/solicitacoes");
  const back = role === "operator" ? `/operador/solicitacoes/${id.data}` : `/loja/solicitacoes/${id.data}`;
  const reason = reasonSchema.safeParse(reasonOf(formData));
  if (!reason.success || field(formData, "confirm") !== "yes") redirect(`${back}?erro=cancelamento`);
  if (role !== "operator") {
    const { data: blocked } = await context.client.rpc("store_billing_block", { p_store_id: null });
    if (blocked === true) redirect("/loja/mensalidade?bloqueado=1");
  }
  const { error } = await context.client.rpc("cancel_application", { p_application_id: id.data, p_reason: reason.data });
  if (error) redirect(`${back}?erro=cancelamento`);
  revalidatePath(back);
  redirect(`${back}?cancelado=1`);
}

/** Operator cancels a completed sale: open installments, reminders and a pending entry. */
export async function cancelSale(formData: FormData) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator") redirect("/acesso-negado");
  const saleId = z.uuid().safeParse(field(formData, "sale_id"));
  const applicationId = z.uuid().safeParse(field(formData, "application_id"));
  if (!saleId.success || !applicationId.success) redirect("/operador/solicitacoes");
  const back = `/operador/solicitacoes/${applicationId.data}`;
  const reason = reasonSchema.safeParse(reasonOf(formData));
  if (!reason.success || field(formData, "confirm") !== "yes") redirect(`${back}?erro=cancelamento`);
  const { error } = await context.client.rpc("cancel_sale", { p_sale_id: saleId.data, p_reason: reason.data });
  if (error) redirect(`${back}?erro=cancelamento`);
  revalidatePath(back);
  revalidatePath("/operador/vencidas");
  redirect(`${back}?cancelado=1`);
}

/** Operator cancels one open installment. */
export async function cancelInstallment(formData: FormData) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator") redirect("/acesso-negado");
  const installmentId = z.uuid().safeParse(field(formData, "installment_id"));
  const applicationId = z.uuid().safeParse(field(formData, "application_id"));
  if (!installmentId.success || !applicationId.success) redirect("/operador/solicitacoes");
  const back = `/operador/solicitacoes/${applicationId.data}`;
  const reason = reasonSchema.safeParse(reasonOf(formData));
  if (!reason.success) redirect(`${back}?erro=cancelamento`);
  const { error } = await context.client.rpc("cancel_installment", { p_installment_id: installmentId.data, p_reason: reason.data });
  if (error) redirect(`${back}?erro=cancelamento`);
  revalidatePath(back);
  redirect(`${back}?cancelado=1`);
}
