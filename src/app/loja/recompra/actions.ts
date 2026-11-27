"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireStoreCan } from "@/lib/store/context";
import { customerFileNavigation } from "@/lib/store/customer-file-navigation";
import { storeContactPhone } from "@/lib/store/list-filters";
import { repurchaseFilters, repurchaseQuery } from "@/lib/store/repurchase";

const invitationSchema = z.object({ phone: z.string(), store_name: z.string().min(1) });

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

export async function openRepurchaseInvitation(form: FormData) {
  const { client, storeId } = await requireStoreCan("clientes_ler");
  const query = repurchaseQuery(repurchaseFilters(Object.fromEntries(form)));
  const id = z.uuid().safeParse(form.get("customer_id"));
  const unavailable = id.success && form.get("origem_convite") === "ficha"
    ? customerFileNavigation(id.data, {
      origem: form.get("origem"), pagina: form.get("pagina"), voltar: form.get("voltar"),
    }).detailHref(form.get("aba") === "contatos" ? "contatos" : "resumo", "convite")
    : `/loja/recompra?${query}&erro=convite`;
  if (!id.success || form.get("unidade") !== storeId) redirect(unavailable);
  const { data, error } = await client.rpc("store_repurchase_invitation", { p_customer_id: id.data });
  const invitation = invitationSchema.safeParse(data);
  if (error || !invitation.success) redirect(unavailable);
  const phone = storeContactPhone(invitation.data.phone);
  if (!phone) redirect(unavailable);
  const message = `Olá! Aqui é da ${invitation.data.store_name}. Temos novidades na loja. Quer conhecer as opções para uma nova compra?`;
  redirect(`https://wa.me/${phone}?${new URLSearchParams({ text: message })}`);
}
