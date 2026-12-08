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
    if (match) {
      // Invited earlier but never accepted (expired, lost or in spam): send the invite again instead of silently doing nothing.
      if (!match.email_confirmed_at) {
        const sent = await sendUserInvite(admin, email, panel);
        if (!sent.ok) return sent;
      }
      return { ok: true, userId: match.id, existing: true };
    }
    if (data.users.length < 1000) break;
  }
  const sent = await sendUserInvite(admin, email, panel);
  if (!sent.ok) return sent;
  return { ok: true, userId: sent.userId, existing: false };
}

/** The link opens on the panel of the person who receives it (each host has its own session). */
function confirmUrl(panel: "store" | "operator") {
  const host = panel === "operator" ? process.env.ADMIN_HOST : process.env.STORE_HOST;
  const appUrl = (host ? `https://${host}` : process.env.APP_URL)?.replace(/\/+$/, "") || "https://crediario.sejacredmais.com";
  return `${appUrl}/auth/confirm`;
}

/** Same recovery e-mail as "Esqueci minha senha". Callers must have authorized the target with the session first. */
export async function sendPasswordLink(admin: SupabaseClient, email: string) {
  const { error } = await admin.auth.resetPasswordForEmail(email, { redirectTo: confirmUrl("store") });
  return { ok: !error };
}

export async function sendUserInvite(admin: SupabaseClient, email: string, panel: "store" | "operator") {
  const { data, error } = await admin.auth.admin.inviteUserByEmail(email, { redirectTo: confirmUrl(panel) });
  if (error || !data.user) return { ok: false as const, reason: "email" as const };
  return { ok: true as const, userId: data.user.id };
}
