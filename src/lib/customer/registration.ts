import "server-only";
import { cookies } from "next/headers";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export const REGISTRATION_COOKIE = "cmp_cliente_cadastro";
export const REGISTRATION_COOKIE_OPTIONS = { httpOnly: true, secure: true, sameSite: "lax", path: "/" } as const;

export async function registrationToken() {
  const value = (await cookies()).get(REGISTRATION_COOKIE)?.value ?? "";
  return /^[A-Za-z0-9_-]{43}$/.test(value) ? value : null;
}

export function registrationSessionRpc(name: "customer_registration_session" | "end_customer_registration", hash: string) {
  return createSupabaseAdminClient()?.rpc(name, { p_session_hash: hash });
}
