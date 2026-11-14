"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getAccessContext } from "@/lib/auth/access";
import { EXPENSE_CATEGORIES } from "@/lib/capacity/analyze";
import { refreshCapacitySnapshot } from "@/lib/capacity/load";
import { operatorCan } from "@/lib/operator/permissions";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { parseMoneyCents } from "@/lib/ui/money";

const text = (formData: FormData, key: string) => { const value = formData.get(key); return typeof value === "string" ? value.trim() : ""; };

const schema = z.object({
  application_id: z.uuid(),
  target_type: z.enum(["group", "income", "declared", "extra"]),
  target_key: z.string().min(1).max(80),
  category: z.enum(["exclude", "income", "auto", ...Object.keys(EXPENSE_CATEGORIES) as [string, ...string[]]]),
  reason: z.string().min(3).max(300),
});

/** Operator (credit) corrects a classification, the income or an expense, with a reason. Stored append-only and audited by the database. */
export async function adjustCapacity(formData: FormData) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator") redirect("/acesso-negado");
  if (!operatorCan(context.membership.operator_role ?? "admin", "credit")) redirect("/operador/fila?sem-permissao=1");
  const applicationId = z.uuid().safeParse(text(formData, "application_id"));
  if (!applicationId.success) redirect("/operador/fila");
  const back = text(formData, "back") === "analise" ? `/operador/analise?id=${applicationId.data}` : `/operador/solicitacoes/${applicationId.data}`;
  const sep = back.includes("?") ? "&" : "?";
  const parsed = schema.safeParse({
    application_id: applicationId.data, target_type: text(formData, "target_type"), target_key: text(formData, "target_key") || "renda",
    category: text(formData, "category"), reason: text(formData, "reason"),
  });
  if (!parsed.success) redirect(`${back}${sep}capacidade=invalido#capacidade`);

  const rawValue = text(formData, "monthly");
  const monthly = rawValue ? parseMoneyCents(rawValue) : null;
  const needsValue = parsed.data.target_type === "income" || parsed.data.target_type === "extra" || (parsed.data.target_type === "declared" && parsed.data.category !== "exclude" && parsed.data.category !== "auto");
  if ((monthly !== null && !Number.isInteger(monthly)) || (needsValue && parsed.data.category !== "auto" && monthly === null)) redirect(`${back}${sep}capacidade=valor#capacidade`);

  const { error } = await context.client.rpc("add_capacity_adjustment", {
    p_application_id: parsed.data.application_id, p_target_type: parsed.data.target_type, p_target_key: parsed.data.target_key,
    p_category: parsed.data.category, p_monthly_cents: monthly, p_reason: parsed.data.reason,
  });
  if (error) redirect(`${back}${sep}capacidade=falha#capacidade`);
  // New version of the analysis for the history; the page itself always recomputes from the stored evidence.
  const admin = createSupabaseAdminClient();
  if (admin) await refreshCapacitySnapshot(admin, parsed.data.application_id).catch(() => null);
  revalidatePath(back.split("?")[0]);
  redirect(`${back}${sep}capacidade=ok#capacidade`);
}
