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
