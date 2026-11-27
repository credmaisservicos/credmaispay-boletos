"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireOperatorPermission } from "@/lib/operator/context";
import { requireStore } from "@/lib/store/context";

export async function recordAccessReview(data: FormData) {
  const area = data.get("area");
  if (area !== "operator" && area !== "store") redirect("/acesso-negado");
  const path = area === "operator" ? "/operador/equipe" : "/loja/equipe";
  if (data.get("confirm") !== "yes") redirect(`${path}?revisao=erro#revisar-acessos`);
  const context = area === "operator" ? await requireOperatorPermission("admin") : await requireStore();
  if (area === "store" && context.membership.role !== "store_admin") redirect("/acesso-negado");
  const { data: saved, error } = await context.client.rpc("record_access_review", { p_area: area });
  if (error || saved !== true) redirect(`${path}?revisao=erro#revisar-acessos`);
  revalidatePath(path);
  redirect(`${path}?revisao=ok#revisar-acessos`);
}
