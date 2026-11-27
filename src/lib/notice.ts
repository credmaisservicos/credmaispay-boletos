import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { unstable_cache } from "next/cache";
import type { Membership } from "@/lib/auth/access";
import { isPreviewMode } from "@/lib/preview/client";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getServerSupabaseConfig } from "@/lib/supabase/env";

export const PLATFORM_NOTICE_TAG = "platform-panel-notice";
const MAX_AGE_SECONDS = 30;

async function readNotice(client: SupabaseClient) {
  const { data, error } = await client.from("platform_settings").select("notice_text, notice_until").eq("singleton", true).maybeSingle();
  if (error || !data || typeof data.notice_text !== "string") throw new Error("Platform notice unavailable");
  const expiresAt = data.notice_until === null ? null : typeof data.notice_until === "string" ? Date.parse(data.notice_until) : NaN;
  if (expiresAt !== null && !Number.isFinite(expiresAt)) throw new Error("Invalid platform notice expiration");
  return { text: data.notice_text, expiresAt };
}

function cachedNotice(source: string) {
  // The cache entry contains the global banner only. No request client, cookies or unit enter the cache scope.
  return unstable_cache(async () => {
    const client = createSupabaseAdminClient();
    if (!client) throw new Error("Platform notice service unavailable");
    const checkedAt = Date.now();
    return { notice: await readNotice(client), checkedAt };
  }, ["platform-panel-notice-v1", source], { tags: [PLATFORM_NOTICE_TAG], revalidate: MAX_AGE_SECONDS })();
}

function activeText(notice: Awaited<ReturnType<typeof readNotice>> | null) {
  return notice && (notice.expiresAt === null || notice.expiresAt > Date.now()) ? notice.text || null : null;
}

/** Active platform notice (maintenance banner) for both panels; empty or expired notices are hidden. */
export async function loadPlatformNotice(client: SupabaseClient, membership: Membership | null) {
  if (!membership?.active || (membership.role !== "operator"
    && (!membership.store_id || !["store_admin", "store_staff"].includes(membership.role)))) return null;

  const config = await isPreviewMode() ? null : getServerSupabaseConfig();
  if (config) {
    const { origin, pathname } = new URL(config.url);
    const entry = await cachedNotice(origin + pathname).catch(() => null);
    const age = entry ? Date.now() - entry.checkedAt : Infinity;
    if (entry && age >= 0 && age < MAX_AGE_SECONDS * 1_000) return activeText(entry.notice);
  }
  // Next can serve a stale entry while revalidating. After the hard limit, read the current row under RLS.
  return activeText(await readNotice(client).catch(() => null));
}
