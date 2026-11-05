"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireOperator } from "@/lib/operator/context";
import { normalizeSavedQueueFilter } from "@/lib/operator/saved-queue-filter";

const field = (formData: FormData, key: string) => {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
};

function queueLocation(query: string, status?: "salvo" | "removido" | "erro") {
  const search = new URLSearchParams(query);
  if (status) search.set(status, status === "erro" ? "filtro" : "1");
  const value = search.toString();
  return value ? "/operador/fila?" + value : "/operador/fila";
}

export async function saveQueueFilter(formData: FormData) {
  const { client, user } = await requireOperator();
  const name = field(formData, "name");
  const query = normalizeSavedQueueFilter(field(formData, "query"));
  if (!name || [...name].length > 40 || query === null) redirect(queueLocation(query ?? "", "erro"));

  const { error } = await client.from("operator_saved_filters").insert({ user_id: user.id, name, query });
  if (error) redirect(queueLocation(query, "erro"));

  revalidatePath("/operador/fila");
  redirect(queueLocation(query, "salvo"));
}

export async function deleteQueueFilter(formData: FormData) {
  const { client, user } = await requireOperator();
  const id = z.uuid().safeParse(field(formData, "id"));
  const query = normalizeSavedQueueFilter(field(formData, "query"));
  if (!id.success || query === null) redirect(queueLocation(query ?? "", "erro"));

  const { data, error } = await client.from("operator_saved_filters").delete()
    .eq("id", id.data).eq("user_id", user.id).select("id");
  if (error || !data?.length) redirect(queueLocation(query, "erro"));

  revalidatePath("/operador/fila");
  redirect(queueLocation(query, "removido"));
}
