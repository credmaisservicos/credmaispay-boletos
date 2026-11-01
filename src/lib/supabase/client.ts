"use client";

import { createBrowserClient } from "@supabase/ssr";
import { shouldCreateBrowserSupabaseClient } from "@/lib/preview/policy.mjs";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

export const supabaseConfigured = Boolean(url && publishableKey);

export function createSupabaseBrowserClient() {
  if (typeof document === "undefined" || !shouldCreateBrowserSupabaseClient(supabaseConfigured, document.cookie)) return null;
  if (!url || !publishableKey) return null;
  return createBrowserClient(url, publishableKey);
}
