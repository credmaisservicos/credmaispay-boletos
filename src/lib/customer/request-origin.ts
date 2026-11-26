import "server-only";
import { createHmac } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getServerSupabaseConfig } from "@/lib/supabase/env";

export type CustomerOriginScope = "message" | "verify" | "passkey" | "identity_capture" | "ficha";

/** Produces a keyed, non-reversible origin identifier for database rate limits. */
export function customerRequestOriginHash(request: Request): string | null {
  const secret = getServerSupabaseConfig()?.secretKey;
  if (!secret) return null;
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const address = (request.headers.get("cf-connecting-ip") ?? request.headers.get("x-real-ip") ?? forwarded ?? "unknown").slice(0, 100);
  return createHmac("sha256", secret).update(`customer-login:${address}`).digest("hex");
}

export async function checkCustomerRequestOrigin(admin: SupabaseClient, request: Request, scope: CustomerOriginScope): Promise<"ok" | "too_many" | "unavailable"> {
  return consumeLimit(admin, customerRequestOriginHash(request), scope);
}

export async function checkFichaConfirmationPhone(admin: SupabaseClient, nationalNumber: string) {
  const secret = getServerSupabaseConfig()?.secretKey;
  if (!secret || !/^\d{10,11}$/.test(nationalNumber)) return "unavailable";
  const key = createHmac("sha256", secret).update(`ficha-confirmation-phone:55${nationalNumber}`).digest("hex");
  return consumeLimit(admin, key, "ficha_phone");
}

async function consumeLimit(admin: SupabaseClient, originHash: string | null, scope: CustomerOriginScope | "ficha_phone") {
  if (!originHash) return "unavailable";
  try {
    const { data, error } = await admin.rpc("consume_customer_login_origin", { p_origin_hash: originHash, p_scope: scope });
    return !error && (data === "ok" || data === "too_many") ? data : "unavailable";
  } catch {
    return "unavailable";
  }
}
