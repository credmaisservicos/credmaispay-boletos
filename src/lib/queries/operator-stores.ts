import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

type StoreOption = { id: string; name: string };
type StoreOptionRow = StoreOption & { neighborhood?: string | null; city?: string | null; state?: string | null };
const PAGE_SIZE = 1000;

export async function loadOperatorStoreOptions(client: SupabaseClient, scope: "all" | "active" | "materials" | "reports" | "pilot" = "all") {
  const stores: StoreOption[] = [];
  let cursor: string | undefined;
  do {
    const source = client.from("stores");
    let query = (scope === "pilot" ? source.select("id, name, neighborhood, city, state") : source.select("id, name")).order("id");
    if (scope === "materials" || scope === "reports") query = query.not("slug", "like", "loja-teste-qa-%");
    if (scope === "materials" || scope === "active" || scope === "pilot") query = query.eq("active", true);
    if (cursor) query = query.gt("id", cursor);
    const { data, error } = await query.limit(PAGE_SIZE);
    if (error) return { data: null, error };
    if (scope === "pilot") {
      const rows: StoreOptionRow[] = data ?? [];
      for (const { id, name, neighborhood, city, state } of rows) {
        stores.push({ id, name: [name, neighborhood, [city, state].filter(Boolean).join("/")].filter(Boolean).join(" · ") });
      }
    } else stores.push(...(data ?? []));
    cursor = data?.length === PAGE_SIZE ? data.at(-1)?.id : undefined;
  } while (cursor);
  return { data: stores.sort((a, b) => a.name.localeCompare(b.name, "pt-BR") || a.id.localeCompare(b.id)), error: null };
}
