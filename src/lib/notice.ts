import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

// The notice is one global row read by every panel page; keep it in memory for a short while.
// shortcut: per-process cache (one app container); a second instance would see a change up to 30 s late.
const TTL_MS = 30_000;
let cached: { at: number; text: string | null; until: string | null } | null = null;

/** Drops the cached notice so a change saved in Configurações shows on the next page. */
export function clearPlatformNoticeCache() {
  cached = null;
}

/** Active platform notice (maintenance banner) for both panels; empty or expired notices are hidden. */
export async function loadPlatformNotice(client: SupabaseClient) {
  if (!cached || Date.now() - cached.at > TTL_MS) {
    const { data, error } = await client.from("platform_settings").select("notice_text, notice_until").eq("singleton", true).maybeSingle();
    if (error) return null;
    cached = { at: Date.now(), text: (data?.notice_text as string | null) ?? null, until: (data?.notice_until as string | null) ?? null };
  }
  if (!cached.text) return null;
  if (cached.until && new Date(cached.until).getTime() < Date.now()) return null;
  return cached.text;
}
