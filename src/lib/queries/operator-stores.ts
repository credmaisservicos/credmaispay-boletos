import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

type StoreOption = { id: string; name: string };
const PAGE_SIZE = 1000;

export async function loadOperatorStoreOptions(client: SupabaseClient, scope: "all" | "active" | "materials" | "reports" = "all") {
  const stores: StoreOption[] = [];
  let cursor: string | undefined;
  do {
    let query = client.from("stores").select("id, name").order("id");
    if (scope === "materials" || scope === "reports") query = query.not("slug", "like", "loja-teste-qa-%");
    if (scope === "materials" || scope === "active") query = query.eq("active", true);
    if (cursor) query = query.gt("id", cursor);
    const { data, error } = await query.limit(PAGE_SIZE);
    if (error) return { data: null, error };
    stores.push(...(data ?? []));
    cursor = data?.length === PAGE_SIZE ? data.at(-1)?.id : undefined;
  } while (cursor);
  return { data: stores.sort((a, b) => a.name.localeCompare(b.name, "pt-BR") || a.id.localeCompare(b.id)), error: null };
}
