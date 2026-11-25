"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getAccessContext } from "@/lib/auth/access";
import { operatorCan } from "@/lib/operator/permissions";

export async function setStoreNetworkAdmin(formData: FormData) {
  const context = await getAccessContext(["operator"]);
  if (!context?.membership?.active || context.membership.role !== "operator"
    || !operatorCan(context.membership.operator_role, "admin")) redirect("/acesso-negado");
  const store = z.uuid().safeParse(formData.get("store_id"));
  if (!store.success) redirect("/operador/lojas");
  const back = "/operador/lojas/" + store.data;
  const removal = formData.get("remove") === "yes";
  const member = z.uuid().safeParse(formData.get("user_id"));
  if (!removal && !member.success) redirect(back + "?rede=erro#gestao-da-rede");
  const { error } = await context.client.rpc("set_store_network_admin", {
    p_store_id: store.data,
    p_user_id: removal ? null : member.data,
  });
  revalidatePath(back);
  redirect(back + "?rede=" + (error ? "erro" : removal ? "desativada" : "ativada") + "#gestao-da-rede");
}
