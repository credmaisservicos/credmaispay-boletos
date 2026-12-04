import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { getPublicSupabaseConfig, serverFetch } from "@/lib/supabase/env";
import { requestedUnitFromRequest } from "@/lib/store/active-unit.ts";
import { ACTIVE_UNIT_HEADER } from "@/lib/store/active-unit.mjs";

/**
 * `unit` is the store the database must treat as active for this client (header x-active-store; the
 * database checks it against the user's access). Omitted: the unit the request names; null: none.
 */
export async function createSupabaseServerClient(options: { unit?: string | null } = {}) {
  const config = getPublicSupabaseConfig();
  if (!config) return null;

  const cookieStore = await cookies();
  const unit = options.unit === undefined ? await requestedUnitFromRequest() : options.unit;

  return createServerClient(config.url, config.publishableKey, {
    global: { fetch: serverFetch, headers: unit ? { [ACTIVE_UNIT_HEADER]: unit } : undefined },
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
        } catch {
          // Server Components cannot write cookies; the Proxy refreshes sessions.
        }
      },
    },
  });
}
