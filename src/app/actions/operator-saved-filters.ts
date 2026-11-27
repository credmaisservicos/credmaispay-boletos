"use server";

import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireOperator } from "@/lib/operator/context";
import { normalizeSavedQueueFilter } from "@/lib/operator/saved-queue-filter";
import { normalizeSavedRequestsView } from "@/lib/operator/saved-requests-view";
import { isOperatorListFilterScope, normalizeOperatorListFilter, operatorListFilterHref } from "@/lib/operator/saved-list-filters";

const field = (formData: FormData, key: string) => {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
};

function location(path: string, query: string, status?: "salvo" | "removido" | "erro") {
  const search = new URLSearchParams(query);
  if (status) search.set(status, status === "erro" ? "filtro" : "1");
  const value = search.toString();
  return value ? path + "?" + value : path;
}
const queueLocation = (query: string, status?: "salvo" | "removido" | "erro") => location("/operador/fila", query, status);
const requestsLocation = (query: string, status?: "salvo" | "removido" | "erro") => location("/operador/solicitacoes", query, status);

export async function saveQueueFilter(formData: FormData) {
  const { client, user } = await requireOperator();
  const name = field(formData, "name");
  const query = normalizeSavedQueueFilter(field(formData, "query"));
  if (!name || [...name].length > 40 || query === null) redirect(queueLocation(query ?? "", "erro"));

  const { error } = await client.from("operator_saved_filters").insert({ user_id: user.id, page: "fila", name, query });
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
    .eq("id", id.data).eq("user_id", user.id).eq("page", "fila").select("id");
  if (error || !data?.length) redirect(queueLocation(query, "erro"));

  revalidatePath("/operador/fila");
  redirect(queueLocation(query, "removido"));
}

/** Saves the current query of the requests list as a named view (same table, page = "solicitacoes"). */
export async function saveRequestsView(formData: FormData) {
  const { client, user } = await requireOperator();
  const name = field(formData, "name");
  const query = normalizeSavedRequestsView(field(formData, "query"));
  if (!name || [...name].length > 40 || query === null) redirect(requestsLocation(query ?? "", "erro"));

  const { error } = await client.from("operator_saved_filters").insert({ user_id: user.id, page: "solicitacoes", name, query });
  if (error) redirect(requestsLocation(query, "erro"));

  revalidatePath("/operador/solicitacoes");
  redirect(requestsLocation(query, "salvo"));
}

export async function deleteRequestsView(formData: FormData) {
  const { client, user } = await requireOperator();
  const id = z.uuid().safeParse(field(formData, "id"));
  const query = normalizeSavedRequestsView(field(formData, "query"));
  if (!id.success || query === null) redirect(requestsLocation(query ?? "", "erro"));

  const { data, error } = await client.from("operator_saved_filters").delete()
    .eq("id", id.data).eq("user_id", user.id).eq("page", "solicitacoes").select("id");
  if (error || !data?.length) redirect(requestsLocation(query, "erro"));

  revalidatePath("/operador/solicitacoes");
  redirect(requestsLocation(query, "removido"));
}

function listFilterTarget(formData: FormData) {
  const scope = field(formData, "scope");
  if (!isOperatorListFilterScope(scope)) redirect("/operador");
  return { scope, query: normalizeOperatorListFilter(scope, field(formData, "query")) };
}

/** New list shortcuts get a label from the selected fields and never persist free text. */
export async function saveOperatorListFilter(formData: FormData) {
  const { client, user } = await requireOperator();
  const { scope, query } = listFilterTarget(formData);
  if (!query) redirect(operatorListFilterHref(scope, "", "erro"));
  const name = createHash("sha256").update(query).digest("hex").slice(0, 40);
  const { error } = await client.from("operator_saved_filters").insert({ user_id: user.id, page: scope, name, query });
  if (error) redirect(operatorListFilterHref(scope, query, "erro"));
  revalidatePath("/operador/" + scope);
  redirect(operatorListFilterHref(scope, query, "salvo"));
}

export async function deleteOperatorListFilter(formData: FormData) {
  const { client, user } = await requireOperator();
  const { scope, query } = listFilterTarget(formData);
  const id = z.uuid().safeParse(field(formData, "id"));
  if (!id.success || query === null) redirect(operatorListFilterHref(scope, query ?? "", "erro"));
  const { data, error } = await client.from("operator_saved_filters").delete()
    .eq("id", id.data).eq("user_id", user.id).eq("page", scope).select("id");
  if (error || !data?.length) redirect(operatorListFilterHref(scope, query, "erro"));
  revalidatePath("/operador/" + scope);
  redirect(operatorListFilterHref(scope, query, "removido"));
}
