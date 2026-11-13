import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * The product list of the proposal is capped, so a product linked to the form ("Vender este", saved proposal) may sit
 * outside it. It is then read on its own with the same rules (this store, active). Failure is reported, never hidden.
 */
export async function withWantedProduct<Row extends { id: string }>(client: SupabaseClient, storeId: string, columns: string, listed: Row[], wantedId: unknown) {
  if (typeof wantedId !== "string" || !/^[0-9a-f-]{36}$/i.test(wantedId) || listed.some((row) => row.id === wantedId)) return { rows: listed, failed: false };
  const { data, error } = await client.from("store_products").select(columns).eq("id", wantedId).eq("store_id", storeId).eq("active", true).maybeSingle();
  if (error) return { rows: listed, failed: true };
  return { rows: data ? [...listed, data as unknown as Row] : listed, failed: false };
}
