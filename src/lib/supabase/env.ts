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
  // This image is shared by staging and production. Privileged clients use the runtime project.
  const env = process.env;
  const result = serverConfigSchema.safeParse({
    url: env.NEXT_PUBLIC_SUPABASE_URL,
    publishableKey: env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    secretKey: env.SUPABASE_SECRET_KEY,
  });

  return result.success ? result.data : null;
}

/**
 * Server-side Supabase calls go over the Docker network when SUPABASE_INTERNAL_URL is set (about 3 ms instead of
 * ~23 ms through the public TLS proxy). Only the transport changes: clients, cookie names and links keep the public URL.
 */
export const serverFetch: typeof fetch = (input, init) => {
  const env = process.env;
  const internal = env.SUPABASE_INTERNAL_URL?.replace(/\/+$/, "");
  const url = input instanceof URL ? input.href : input;
  if (internal && typeof url === "string") {
    const publicUrl = [env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_URL]
      .map((value) => value?.replace(/\/+$/, ""))
      .find((value) => value && (url === value || url.startsWith(value + "/")));
    if (!publicUrl) return fetch(input, init);
    const path = url.slice(publicUrl.length);
    // Optional direct hops that skip the API gateway (~25 ms each): PostgREST and Auth verify the JWT themselves.
    const rest = process.env.SUPABASE_REST_INTERNAL_URL?.replace(/\/+$/, "");
    if (rest && path.startsWith("/rest/v1/")) return fetch(rest + path.slice("/rest/v1".length), init);
    const auth = process.env.SUPABASE_AUTH_INTERNAL_URL?.replace(/\/+$/, "");
    if (auth && path.startsWith("/auth/v1/")) return fetch(auth + path.slice("/auth/v1".length), init);
    return fetch(internal + path, init);
  }
  return fetch(input, init);
};
