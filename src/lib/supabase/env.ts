import "server-only";
import { z } from "zod";

const publicConfigSchema = z.object({
  url: z.url(),
  publishableKey: z.string().min(1),
});

export function getPublicSupabaseConfig() {
  const result = publicConfigSchema.safeParse({
    url: process.env.NEXT_PUBLIC_SUPABASE_URL,
    publishableKey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  });

  return result.success ? result.data : null;
}

const serverConfigSchema = publicConfigSchema.extend({
  secretKey: z.string().min(1),
});

export function getServerSupabaseConfig() {
  const result = serverConfigSchema.safeParse({
    url: process.env.NEXT_PUBLIC_SUPABASE_URL,
    publishableKey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    secretKey: process.env.SUPABASE_SECRET_KEY,
  });

  return result.success ? result.data : null;
}

/**
 * Server-side Supabase calls go over the Docker network when SUPABASE_INTERNAL_URL is set (about 3 ms instead of
 * ~23 ms through the public TLS proxy). Only the transport changes: clients, cookie names and links keep the public URL.
 */
export const serverFetch: typeof fetch = (input, init) => {
  const internal = process.env.SUPABASE_INTERNAL_URL?.replace(/\/+$/, "");
  const publicUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/+$/, "");
  const url = input instanceof URL ? input.href : input;
  if (internal && publicUrl && typeof url === "string" && (url === publicUrl || url.startsWith(`${publicUrl}/`))) {
    return fetch(internal + url.slice(publicUrl.length), init);
  }
  return fetch(input, init);
};
