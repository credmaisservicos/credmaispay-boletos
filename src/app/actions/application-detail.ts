"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getAccessContext } from "@/lib/auth/access";
import { operatorCan } from "@/lib/operator/permissions";

/** Manual priority from the request sheet; same database rule as the queue, but it returns to the sheet. */
export async function setApplicationPriorityOnSheet(formData: FormData) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator") redirect("/acesso-negado");
  if (!operatorCan(context.membership.operator_role ?? "admin", "credit")) redirect("/acesso-negado");
  const raw = formData.get("application_id");
  const id = z.uuid().safeParse(typeof raw === "string" ? raw.trim() : "");
  if (!id.success) redirect("/operador/fila");
  const back = `/operador/solicitacoes/${id.data}`;
  const { error } = await (context.client as unknown as SupabaseClient).rpc("set_application_priority", { p_id: id.data, p_priority: formData.get("priority") === "1" });
  if (error) redirect(`${back}?erro=prioridade`);
  revalidatePath("/operador/fila");
  redirect(`${back}?prioridade=1`);
}
