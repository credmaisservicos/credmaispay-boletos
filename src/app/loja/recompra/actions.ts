"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireStoreCan } from "@/lib/store/context";
import { repurchaseFilters, repurchaseQuery } from "@/lib/store/repurchase";

export async function markRepurchaseContacted(form: FormData) {
  const { client } = await requireStoreCan(["clientes_ler", "clientes_editar"]);
  const query = repurchaseQuery(repurchaseFilters(Object.fromEntries(form)));
  const id = z.uuid().safeParse(form.get("customer_id"));
  if (!id.success) redirect(`/loja/recompra?${query}&erro=contato`);
  const { data, error } = await client.rpc("store_mark_repurchase_contacted", { p_customer_id: id.data });
  if (error || data !== true) redirect(`/loja/recompra?${query}&erro=contato`);
  revalidatePath("/loja/recompra");
  redirect(`/loja/recompra?${query}&salvo=contato`);
}
