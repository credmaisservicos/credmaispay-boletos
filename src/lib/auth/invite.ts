import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

export type InviteResult = { ok: true; userId: string; existing: boolean } | { ok: false; reason: "lookup" | "email" };

/**
 * Finds an Auth user by e-mail or sends a Supabase invite. Uses the admin client, which AGENTS.md
 * reserves for invites; callers must have validated the inviter's role first.
 */
export async function findOrInviteUser(admin: SupabaseClient, email: string, panel: "store" | "operator" = "store"): Promise<InviteResult> {
  for (let page = 1; page <= 20; page += 1) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) return { ok: false, reason: "lookup" };
    const match = data.users.find((user) => user.email?.toLowerCase() === email);
    if (match) return { ok: true, userId: match.id, existing: true };
    if (data.users.length < 1000) break;
  }
  // The invite link opens on the panel of the invited person (each host has its own session).
  const host = panel === "operator" ? process.env.ADMIN_HOST : process.env.STORE_HOST;
  const appUrl = (host ? `https://${host}` : process.env.APP_URL)?.replace(/\/+$/, "") || "https://crediario.sejacredmais.com";
  const { data, error } = await admin.auth.admin.inviteUserByEmail(email, { redirectTo: `${appUrl}/auth/confirm` });
  if (error || !data.user) return { ok: false, reason: "email" };
  return { ok: true, userId: data.user.id, existing: false };
}
