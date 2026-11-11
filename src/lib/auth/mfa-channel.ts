import type { SupabaseClient } from "@supabase/supabase-js";

export type MessageChannel = "whatsapp" | "email";

/** Records where the next two-step code goes (read by the auth SMS hook), then asks Supabase Auth for the code. */
export async function sendMessageCode(client: SupabaseClient, factorId: string, channel: MessageChannel) {
  const { data: { user } } = await client.auth.getUser();
  if (!user) return null;
  const { error: choiceError } = await client.from("mfa_channel_choices").upsert({ user_id: user.id, channel, updated_at: new Date().toISOString() });
  if (choiceError) return null;
  const { data, error } = await client.auth.mfa.challenge({ factorId });
  return error || !data ? null : data.id;
}
