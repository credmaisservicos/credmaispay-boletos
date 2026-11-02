import "server-only";
import { createClient } from "@supabase/supabase-js";
import { getServerSupabaseConfig, serverFetch } from "@/lib/supabase/env";

export function createSupabaseAdminClient() {
  const config = getServerSupabaseConfig();
  if (!config) return null;

  return createClient(config.url, config.secretKey, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { fetch: serverFetch },
  });
}
