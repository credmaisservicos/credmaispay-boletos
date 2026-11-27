import "server-only";
import { cache } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";

/** Check the unit resolved for this request. The database validates that unit again. */
export const isEnabled = cache(async (client: SupabaseClient, key: string, storeId: string) => {
  try {
    const { data, error } = await client.rpc("store_feature_enabled", { p_key: key, p_store: storeId });
    return !error && data === true;
  } catch {
    return false;
  }
});
