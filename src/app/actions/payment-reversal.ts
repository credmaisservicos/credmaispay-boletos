"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getAccessContext } from "@/lib/auth/access";
import { operatorCan } from "@/lib/operator/permissions";
import { operatorReturnTo } from "@/lib/ui/return-path";

const field = (formData: FormData, key: string) => { const value = formData.get(key); return typeof value === "string" ? value.trim() : ""; };

/** Database refusal -> result flag shown by ReversalNotice. */
const errorFlag = (message: string) => message.includes("payout already sent") ? "erro=desfazer-repasse"
  : message.includes("only a manual payment") ? "erro=desfazer-banco"
    : "erro=desfazer-baixa";

/** Finance/admin undoes a manual write-off. The database re-checks role, method and payout state. */
async function reverse(formData: FormData, kind: "installment" | "entry") {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator") redirect("/acesso-negado");
  const back = (flag: string) => operatorReturnTo(field(formData, "return_to"), "/operador/cobrancas", flag);
  if (!operatorCan(context.membership.operator_role ?? "admin", "finance")) redirect(back("erro=permissao").href);
  const id = z.uuid().safeParse(field(formData, kind === "installment" ? "installment_id" : "sale_id"));
  const reason = z.string().min(3).max(300).safeParse(field(formData, "reason"));
  if (!id.success || !reason.success) redirect(back("erro=desfazer-baixa").href);
  const { error } = kind === "installment"
    ? await context.client.rpc("reverse_manual_payment", { p_installment_id: id.data, p_reason: reason.data })
    : await context.client.rpc("reverse_manual_entry_payment", { p_sale_id: id.data, p_reason: reason.data });
  if (error) redirect(back(errorFlag(error.message ?? "")).href);
  revalidatePath(back("baixa=desfeita").path);
  revalidatePath("/operador/repasses");
  redirect(back("baixa=desfeita").href);
}

export async function reverseManualPayment(formData: FormData) { await reverse(formData, "installment"); }
export async function reverseManualEntryPayment(formData: FormData) { await reverse(formData, "entry"); }
