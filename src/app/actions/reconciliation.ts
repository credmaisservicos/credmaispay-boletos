"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getAccessContext } from "@/lib/auth/access";
import { operatorCan } from "@/lib/operator/permissions";

const field = (formData: FormData, key: string) => { const value = formData.get(key); return typeof value === "string" ? value.trim() : ""; };

const reviewSchema = z.object({
  kind: z.enum(["unknown_charge", "duplicate_payment", "payment_problem", "payout_event"]),
  ref: z.string().min(1).max(120),
  note: z.string().min(3).max(500),
});

/** Finance/admin marks a money exception as checked. The database re-checks the role, the item and audits it. */
export async function reviewReconciliationItem(formData: FormData) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator") redirect("/acesso-negado");
  const back = (flag: string) => `/operador/conciliacao?${flag}`;
  if (!operatorCan(context.membership.operator_role ?? "admin", "finance")) redirect(back("erro=permissao"));
  const parsed = reviewSchema.safeParse({ kind: field(formData, "kind"), ref: field(formData, "ref"), note: field(formData, "note") });
  if (!parsed.success) redirect(back("erro=nota"));
  const { error } = await context.client.rpc("review_reconciliation_item", { p_kind: parsed.data.kind, p_ref: parsed.data.ref, p_note: parsed.data.note });
  if (error) redirect(back(error.code === "P0002" ? "erro=sumiu" : "erro=conferir"));
  revalidatePath("/operador/conciliacao");
  revalidatePath("/operador/saude");
  redirect(back("conferido=1"));
}
