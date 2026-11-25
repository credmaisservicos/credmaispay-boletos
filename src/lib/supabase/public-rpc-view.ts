import { getPublicSupabaseConfig, serverFetch } from "@/lib/supabase/env";

type PublicView<T> = { status: "ok"; data: T | null } | { status: "unavailable" };

/** These public read RPCs report an absent or expired record as JSON null. */
export async function readPublicRpc<T>(name: string, args: Record<string, unknown>): Promise<PublicView<T>> {
  const config = getPublicSupabaseConfig();
  if (!config) return { status: "unavailable" };
  try {
    const response = await serverFetch(`${config.url}/rest/v1/rpc/${name}`, {
      method: "POST", cache: "no-store",
      headers: { apikey: config.publishableKey, Authorization: `Bearer ${config.publishableKey}`, "Content-Type": "application/json" },
      body: JSON.stringify(args),
    });
    if (!response.ok) return { status: "unavailable" };
    return { status: "ok", data: await response.json() as T | null };
  } catch {
    return { status: "unavailable" };
  }
}
