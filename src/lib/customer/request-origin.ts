import "server-only";
import { createHmac } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getServerSupabaseConfig } from "@/lib/supabase/env";

export type CustomerOriginScope = "message" | "verify" | "passkey" | "identity_capture";

/** Produces a keyed, non-reversible origin identifier for database rate limits. */
export function customerRequestOriginHash(request: Request): string | null {
  const secret = getServerSupabaseConfig()?.secretKey;
  if (!secret) return null;
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const address = (request.headers.get("cf-connecting-ip") ?? request.headers.get("x-real-ip") ?? forwarded ?? "unknown").slice(0, 100);
  return createHmac("sha256", secret).update(`customer-login:${address}`).digest("hex");
}

export async function checkCustomerRequestOrigin(admin: SupabaseClient, request: Request, scope: CustomerOriginScope): Promise<"ok" | "too_many" | "unavailable"> {
  const originHash = customerRequestOriginHash(request);
  if (!originHash) return "unavailable";
  const { data, error } = await admin.rpc("consume_customer_login_origin", { p_origin_hash: originHash, p_scope: scope });
  if (error) return "unavailable";
  return data === "ok" || data === "too_many" ? data : "unavailable";
}
