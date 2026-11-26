"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getAccessContext } from "@/lib/auth/access";
import { cancelInstallmentCharges } from "@/lib/bank/installment-cancellation";
import { cancelSaleCharges, releaseSaleCancellation } from "@/lib/bank/sale-cancellation";
import { operatorCan } from "@/lib/operator/permissions";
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
  if (role !== "operator" && !storeCan(context.membership, "vendas_cancelar")) redirect("/acesso-negado");
  const id = z.uuid().safeParse(field(formData, "application_id"));
  if (!id.success) redirect(role === "operator" ? "/operador/solicitacoes" : "/loja/solicitacoes");
  const back = role === "operator" ? `/operador/solicitacoes/${id.data}` : `/loja/solicitacoes/${id.data}`;
  const reason = reasonSchema.safeParse(reasonOf(formData));
  if (!reason.success || field(formData, "confirm") !== "yes") redirect(`${back}?erro=cancelamento`);
  const { error } = await context.client.rpc("cancel_application", { p_application_id: id.data, p_reason: reason.data });
  if (error) redirect(`${back}?erro=cancelamento`);
  revalidatePath(back);
  redirect(`${back}?cancelado=1`);
}

/** Operator cancels a completed sale: open installments, reminders and a pending entry. */
export async function cancelSale(formData: FormData) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator"
    || !operatorCan(context.membership.operator_role, "finance")) redirect("/acesso-negado");
  const saleId = z.uuid().safeParse(field(formData, "sale_id"));
  const applicationId = z.uuid().safeParse(field(formData, "application_id"));
  if (!saleId.success || !applicationId.success) redirect("/operador/solicitacoes");
  const back = `/operador/solicitacoes/${applicationId.data}`;
  const reason = reasonSchema.safeParse(reasonOf(formData));
  if (!reason.success || field(formData, "confirm") !== "yes") redirect(`${back}?erro=cancelamento`);
  const { data: blocker, error: blockerError } = await context.client.rpc("sale_cancel_blocker", { p_sale_id: saleId.data });
  if (blockerError || blocker) redirect(`${back}?erro=nao-cancelavel`);
  try { await cancelSaleCharges(saleId.data); }
  catch { redirect(`${back}?erro=cobranca`); }
  let cancellationError: { code?: string } | null = null;
  try { ({ error: cancellationError } = await context.client.rpc("cancel_sale", { p_sale_id: saleId.data, p_reason: reason.data })); }
  catch { cancellationError = { code: "request_failed" }; }
  if (cancellationError) {
    try { await releaseSaleCancellation(saleId.data); } catch { /* reservation expires automatically */ }
    redirect(`${back}?erro=cancelamento`);
  }
  revalidatePath(back);
  revalidatePath("/operador/vencidas");
  redirect(`${back}?cancelado=1`);
}

/** Operator cancels one open installment. */
export async function cancelInstallment(formData: FormData) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator"
    || !operatorCan(context.membership.operator_role, "finance")) redirect("/acesso-negado");
  const installmentId = z.uuid().safeParse(field(formData, "installment_id"));
  const applicationId = z.uuid().safeParse(field(formData, "application_id"));
  if (!installmentId.success || !applicationId.success) redirect("/operador/solicitacoes");
  const back = `/operador/solicitacoes/${applicationId.data}`;
  const reason = reasonSchema.safeParse(reasonOf(formData));
  if (!reason.success) redirect(`${back}?erro=cancelamento`);
  const reservationId = await cancelInstallmentCharges(context.client, installmentId.data).catch(() => null);
  if (!reservationId) redirect(`${back}?erro=parcela-cobranca`);
  try {
    const { error } = await context.client.rpc("cancel_installment", { p_installment_id: installmentId.data, p_reason: reason.data, p_reservation_id: reservationId });
    if (error) throw error;
  } catch {
    redirect(`${back}?erro=parcela-cobranca`);
  }
  revalidatePath(back);
  redirect(`${back}?cancelado=1`);
}
