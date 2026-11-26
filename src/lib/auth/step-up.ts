import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { redirect } from "next/navigation";
import { stepUpHref } from "./step-up-target";

const CODE_METHODS = new Set(["otp", "totp", "phone", "mfa/totp", "mfa/phone"]);

export function recentMfa(claims: { aal?: unknown; amr?: unknown }, seconds = 300, now = Math.floor(Date.now() / 1000)) {
  return claims.aal === "aal2" && Array.isArray(claims.amr) && claims.amr.some(entry =>
    entry && typeof entry === "object" && CODE_METHODS.has(entry.method)
    && Number.isInteger(entry.timestamp) && entry.timestamp >= now - seconds && entry.timestamp <= now);
}

export async function requireFreshMfa(client: SupabaseClient, returnTo: string, seconds = 300) {
  const response = await client.auth.getClaims().catch(() => null);
  if (response?.error || !response?.data?.claims || !recentMfa(response.data.claims, seconds)) redirect(stepUpHref(returnTo));
}
