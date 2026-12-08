import type { SupabaseClient } from "@supabase/supabase-js";

/** Asks Supabase Auth for the two-step code, which the auth SMS hook sends by WhatsApp. */
export async function sendMessageCode(client: SupabaseClient, factorId: string) {
  const { data, error } = await client.auth.mfa.challenge({ factorId });
  return error || !data ? null : data.id;
}
