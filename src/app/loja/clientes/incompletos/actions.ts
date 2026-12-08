"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireStoreCan } from "@/lib/store/context";

const PATH = "/loja/clientes/incompletos";
const field = (data: FormData, key: string) => String(data.get(key) ?? "").trim();

function back(data: FormData, result: Record<string, string>): never {
  const search = new URLSearchParams(result);
  for (const key of ["q", "pagina"]) if (field(data, key)) search.set(key, field(data, key).slice(0, 100));
  redirect(`${PATH}?${search}`);
}

export async function completeIncompleteCustomer(data: FormData) {
  const { client } = await requireStoreCan("clientes_editar");
  const id = z.uuid().safeParse(field(data, "id"));
  if (!id.success) back(data, { erro: "1" });
  const { data: kind, error } = await client.rpc("complete_store_incomplete_customer", {
    p_id: id.data, p_document: field(data, "document").slice(0, 40), p_phone: field(data, "phone").slice(0, 30),
  });
  if (error) back(data, { erro: ({ "22023": "dados", "23505": "repetido", "55001": "contato" } as Record<string, string>)[error.code] ?? "1" });
  revalidatePath("/loja/clientes", "layout");
  back(data, { salvo: kind === "company" ? "empresa" : "cliente" });
}

export async function removeIncompleteCustomer(data: FormData) {
  const { client, storeId } = await requireStoreCan("clientes_editar");
  const id = z.uuid().safeParse(field(data, "id"));
  if (!id.success) back(data, { erro: "1" });
  const { data: removed, error } = await client.from("store_incomplete_customers").delete().eq("id", id.data).eq("store_id", storeId).select("id").maybeSingle();
  if (error || !removed) back(data, { erro: "1" });
  revalidatePath(PATH);
  back(data, { salvo: "removido" });
}
