import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

/** Active platform notice (maintenance banner) for both panels; empty or expired notices are hidden. */
export async function loadPlatformNotice(client: SupabaseClient) {
  const { data } = await client.from("platform_settings").select("notice_text, notice_until").eq("singleton", true).maybeSingle();
  if (!data?.notice_text) return null;
  if (data.notice_until && new Date(data.notice_until).getTime() < Date.now()) return null;
  return data.notice_text as string;
}
