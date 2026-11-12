"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireStore } from "@/lib/store/context";
import { isStoreFilterScope, normalizeStoreSavedFilter, type StoreFilterScope } from "@/lib/store/saved-filters";

const field = (formData: FormData, key: string) => { const value = formData.get(key); return typeof value === "string" ? value.trim() : ""; };

function listLocation(scope: StoreFilterScope, query: string, status: "salva" | "removida" | "erro") {
  const search = new URLSearchParams(query);
  search.set("visao", status);
  return `/loja/${scope}?${search.toString()}`;
}

/** Target list and current query of the form; an unknown list goes back to the panel home. */
function target(formData: FormData) {
  const scope = field(formData, "scope");
  if (!isStoreFilterScope(scope)) redirect("/loja");
  return { scope, query: normalizeStoreSavedFilter(scope, field(formData, "query")) };
}

/** Saves the current filters of a store list under a name (private to the member and the current store). */
export async function saveStoreFilter(formData: FormData) {
  const { client, user, storeId } = await requireStore();
  const { scope, query } = target(formData);
  const name = field(formData, "name");
  if (!name || [...name].length > 40 || !query) redirect(listLocation(scope, query ?? "", "erro"));

  const { error } = await client.from("store_saved_filters").insert({ store_id: storeId, user_id: user.id, scope, name, query });
  if (error) redirect(listLocation(scope, query, "erro"));

  revalidatePath(`/loja/${scope}`);
  redirect(listLocation(scope, query, "salva"));
}

export async function deleteStoreFilter(formData: FormData) {
  const { client, user, storeId } = await requireStore();
  const { scope, query } = target(formData);
  const id = z.uuid().safeParse(field(formData, "id"));
  if (!id.success || query === null) redirect(listLocation(scope, query ?? "", "erro"));

  const { data, error } = await client.from("store_saved_filters").delete()
    .eq("id", id.data).eq("user_id", user.id).eq("store_id", storeId).eq("scope", scope).select("id");
  if (error || !data?.length) redirect(listLocation(scope, query, "erro"));

  revalidatePath(`/loja/${scope}`);
  redirect(listLocation(scope, query, "removida"));
}
