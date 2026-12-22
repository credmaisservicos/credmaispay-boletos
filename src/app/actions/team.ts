"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getAccessContext } from "@/lib/auth/access";
import { requireFreshMfa } from "@/lib/auth/step-up";
import { findOrInviteUser } from "@/lib/auth/invite";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { STORE_CAPABILITIES, permissionOverrides, sameStaffAccess, type StaffProfile } from "@/lib/store/permissions";
import { isPreviewMode } from "@/lib/preview/client";

const field = (formData: FormData, key: string) => {
  const item = formData.get(key);
  return typeof item === "string" ? item.trim() : "";
};

async function requireStoreAdmin() {
  const context = await getAccessContext(["store_admin"]);
  if (!context?.membership?.active || context.membership.role !== "store_admin" || !context.membership.store_id) redirect("/acesso-negado");
  if (!await isPreviewMode()) {
    const [{ data: direct }, centralized] = await Promise.all([
      context.client.from("user_memberships").select("user_id")
        .eq("user_id", context.user.id).eq("store_id", context.membership.store_id).eq("role", "store_admin").eq("active", true).maybeSingle(),
      context.client.rpc("store_team_is_centralized", { p_store_id: context.membership.store_id }),
    ]);
    if (!direct || centralized.error || centralized.data === true) redirect("/acesso-negado");
    await requireFreshMfa(context.client, "/loja/equipe");
  }
  return context;
}

type StoreClient = Awaited<ReturnType<typeof requireStoreAdmin>>["client"];

function readAccess(formData: FormData) {
  const profile = z.enum(["gerente", "vendedor", "caixa"]).safeParse(field(formData, "profile"));
  const sent = new Set(formData.getAll("capability"));
  return profile.success ? { profile: profile.data, chosen: Object.fromEntries(STORE_CAPABILITIES.map(({ key }) => [key, sent.has(key)])) } : null;
}

/**
 * Saves profile and permissions. The database has one call for each, so a profile change first writes every
 * permission explicitly: if a later call fails, the person has the chosen access and never the sum of both.
 */
async function applyStaffAccess(client: StoreClient, userId: string, profile: StaffProfile, chosen: Record<string, boolean>, profileChanged: boolean) {
  if (profileChanged) {
    const { error } = await client.rpc("set_store_staff_permissions", { p_user_id: userId, p_permissions: chosen });
    if (error) return false;
    const { error: profileError } = await client.rpc("set_store_staff_profile", { p_user_id: userId, p_profile: profile });
    if (profileError) return false;
  }
  const { error } = await client.rpc("set_store_staff_permissions", { p_user_id: userId, p_permissions: permissionOverrides(profile, chosen) });
  return !error;
}

/** Store admin invites a staff member to their own store. The database forces the staff role. */
export async function inviteStaffMember(formData: FormData) {
  const context = await requireStoreAdmin();
  const email = z.email().safeParse(field(formData, "email").toLowerCase());
  if (!email.success) redirect("/loja/equipe?erro=email");
  if (email.data === context.user.email?.toLowerCase()) redirect("/loja/equipe?erro=propria");
  // Checked before the invite goes out: a new member without a profile would have full staff access.
  const access = readAccess(formData);
  if (!access) redirect("/loja/equipe?erro=funcao");
  // Someone already on the team keeps their permissions: they are edited or reactivated, never invited over.
  const { data: team, error: teamError } = await context.client.rpc("store_member_access", { p_store_id: context.membership!.store_id! });
  if (teamError) redirect("/loja/equipe?erro=convite");
  if (((team ?? []) as { email: string | null }[]).some((row) => row.email?.toLowerCase() === email.data)) redirect("/loja/equipe?erro=ja-equipe");
  const admin = createSupabaseAdminClient();
  if (!admin) redirect("/loja/equipe?erro=configuracao");
  const invited = await findOrInviteUser(admin, email.data);
  if (!invited.ok) redirect(`/loja/equipe?erro=${invited.reason === "email" ? "envio" : "convite"}`);
  const { error } = await context.client.rpc("assign_store_staff", { p_user_id: invited.userId });
  if (error) redirect(`/loja/equipe?erro=${error.code === "23505" ? "outra-loja" : "convite"}`);
  const accessSaved = await applyStaffAccess(context.client, invited.userId, access.profile, access.chosen, true);
  if (!accessSaved) {
    // Without a saved profile the new member would have full staff access, so the account stays blocked.
    const { error: blockError } = await context.client.rpc("set_store_staff_active", { p_user_id: invited.userId, p_active: false });
    revalidatePath("/loja/equipe");
    redirect(`/loja/equipe?erro=${blockError ? "perfil" : "bloqueado"}`);
  }
  const name = field(formData, "name");
  const { error: nameError } = name ? await context.client.rpc("set_member_display_name", { p_user_id: invited.userId, p_name: name }) : { error: null };
  revalidatePath("/loja/equipe");
  redirect(nameError ? "/loja/equipe?convite=1&erro=nome-convite" : "/loja/equipe?convite=1");
}

/** Store admin resends the invite e-mail to a staff member of their own store who never signed in. */
export async function resendStaffInvite(formData: FormData) {
  const context = await requireStoreAdmin();
  const userId = z.uuid().safeParse(field(formData, "user_id"));
  if (!userId.success) redirect("/loja/equipe?erro=usuario");
  // The session-scoped RPC proves the person belongs to this store; never trust the browser UUID alone.
  const storeId = context.membership!.store_id!;
  const { data, error: accessError } = await context.client.rpc("store_member_access", { p_store_id: storeId });
  if (accessError) redirect("/loja/equipe?erro=indisponivel");
  const member = ((data ?? []) as { user_id: string; email: string; last_sign_in_at: string | null }[]).find((row) => row.user_id === userId.data);
  const { data: membership, error: membershipError } = await context.client.from("user_memberships").select("role, active").eq("user_id", userId.data).eq("store_id", storeId).maybeSingle();
  if (membershipError) redirect("/loja/equipe?erro=indisponivel");
  if (!member || member.last_sign_in_at || membership?.role !== "store_staff" || !membership.active) redirect("/loja/equipe?erro=reenvio");
  const admin = createSupabaseAdminClient();
  if (!admin) redirect("/loja/equipe?erro=configuracao");
  const appUrl = (process.env.STORE_HOST ? `https://${process.env.STORE_HOST}` : process.env.APP_URL)?.replace(/\/+$/, "") || "https://crediario.sejacredmais.com";
  const { error } = await admin.auth.admin.inviteUserByEmail(member.email, { redirectTo: `${appUrl}/auth/confirm` });
  if (error) redirect("/loja/equipe?erro=envio");
  redirect("/loja/equipe?convite=1");
}

/**
 * Store admin saves name, profile and permissions of a staff member of their own store in one form. The database
 * checks the store, the role and that it is not the admin. Access that did not change is not written again.
 */
export async function saveStaffAccess(formData: FormData) {
  const context = await requireStoreAdmin();
  const userId = z.uuid().safeParse(field(formData, "user_id"));
  if (!userId.success || userId.data === context.user.id) redirect("/loja/equipe?erro=usuario");
  const access = readAccess(formData), name = field(formData, "name");
  if (!access) redirect("/loja/equipe?erro=funcao");
  if (name && (name.length < 2 || name.length > 80)) redirect("/loja/equipe?erro=nome");
  // The current access comes from this store's row (session + RLS), never from the form.
  const { data: member } = await context.client.from("user_memberships").select("role, staff_profile, staff_permissions, display_name").eq("user_id", userId.data).eq("store_id", context.membership!.store_id!).maybeSingle();
  if (member?.role !== "store_staff") redirect("/loja/equipe?erro=usuario");
  const current = { ...member, staff_permissions: member.staff_permissions as Record<string, unknown> | null };
  // "reset" clears permissions set elsewhere even when the six choices of this form did not change.
  if ((field(formData, "reset") === "1" || !sameStaffAccess(current, access.profile, access.chosen))
    && !await applyStaffAccess(context.client, userId.data, access.profile, access.chosen, (member.staff_profile ?? "gerente") !== access.profile)) redirect("/loja/equipe?erro=permissoes");
  if (name && name !== member.display_name) {
    const { error } = await context.client.rpc("set_member_display_name", { p_user_id: userId.data, p_name: name });
    if (error) redirect("/loja/equipe?erro=nome");
  }
  revalidatePath("/loja/equipe");
  redirect("/loja/equipe?atualizado=1");
}

const UNIT_PROFILES = ["gerente", "vendedor", "caixa"];

/**
 * The administrator links a person who is already staff of another unit they administer to THIS unit (the unit of
 * the request), with one profile. The database re-checks everything on each call: administrator here, unit of the
 * request, an eligible target (never an administrator, an operator or oneself), and answers ok / already / inactive.
 */
export async function grantUnitStaff(formData: FormData) {
  const context = await requireStoreAdmin();
  const userId = z.uuid().safeParse(field(formData, "user_id"));
  const profile = field(formData, "profile");
  if (!userId.success || userId.data === context.user.id || !UNIT_PROFILES.includes(profile)) redirect("/loja/equipe?erro=vinculo");
  const { data, error } = await context.client.rpc("grant_unit_staff_access", { p_user_id: userId.data, p_store_id: context.membership!.store_id!, p_profile: profile });
  revalidatePath("/loja/equipe");
  redirect(error ? "/loja/equipe?erro=vinculo" : data === "ok" ? "/loja/equipe?acesso=concedido" : data === "already" ? "/loja/equipe?acesso=ja" : data === "inactive" ? "/loja/equipe?erro=inativa" : "/loja/equipe?erro=vinculo");
}

/** Profile of a person in this unit only (their other units keep theirs). */
export async function setUnitStaffProfile(formData: FormData) {
  const context = await requireStoreAdmin();
  const userId = z.uuid().safeParse(field(formData, "user_id"));
  const profile = field(formData, "profile");
  if (!userId.success || userId.data === context.user.id || !UNIT_PROFILES.includes(profile)) redirect("/loja/equipe?erro=usuario");
  const { data, error } = await context.client.rpc("set_unit_staff_profile", { p_user_id: userId.data, p_store_id: context.membership!.store_id!, p_profile: profile });
  if (error || data !== "ok") redirect("/loja/equipe?erro=usuario");
  revalidatePath("/loja/equipe");
  redirect("/loja/equipe?atualizado=1");
}

/** Takes a person out of THIS unit only; never deactivates the account or touches their other units. */
export async function revokeUnitStaff(formData: FormData) {
  const context = await requireStoreAdmin();
  const userId = z.uuid().safeParse(field(formData, "user_id"));
  if (!userId.success || userId.data === context.user.id) redirect("/loja/equipe?erro=usuario");
  const { data, error } = await context.client.rpc("revoke_unit_staff_access", { p_user_id: userId.data, p_store_id: context.membership!.store_id! });
  revalidatePath("/loja/equipe");
  redirect(error ? "/loja/equipe?erro=usuario" : data === "ok" ? "/loja/equipe?acesso=removido" : data === "already" ? "/loja/equipe?acesso=ja-removido" : data === "only_unit" ? "/loja/equipe?erro=unica" : "/loja/equipe?erro=usuario");
}

/** Store admin signs a member of their own store out of every device; the database checks the store. */
export async function endMemberSessions(formData: FormData) {
  const context = await requireStoreAdmin();
  const userId = z.uuid().safeParse(field(formData, "user_id"));
  if (!userId.success || userId.data === context.user.id) redirect("/loja/equipe?erro=usuario");
  const { error } = await context.client.rpc("end_user_sessions", { p_user_id: userId.data });
  if (error) redirect("/loja/equipe?erro=sessoes");
  revalidatePath("/loja/equipe");
  redirect("/loja/equipe?sessoes=1");
}

/** Store admin activates or deactivates a staff member of their own store (never an admin). */
export async function setStaffActive(formData: FormData) {
  const context = await requireStoreAdmin();
  const userId = z.uuid().safeParse(field(formData, "user_id"));
  if (!userId.success) redirect("/loja/equipe?erro=usuario");
  const { error } = await context.client.rpc("set_store_staff_active", { p_user_id: userId.data, p_active: field(formData, "active") === "true" });
  if (error) redirect("/loja/equipe?erro=usuario");
  revalidatePath("/loja/equipe");
  redirect("/loja/equipe?atualizado=1");
}

/** Store admin names a member of their own store (or a member names themself). The database checks the store. */
export async function setMemberName(formData: FormData) {
  const context = await requireStoreAdmin();
  const userId = z.uuid().safeParse(field(formData, "user_id"));
  if (!userId.success) redirect("/loja/equipe?erro=usuario");
  const { error } = await context.client.rpc("set_member_display_name", { p_user_id: userId.data, p_name: field(formData, "name") });
  if (error) redirect("/loja/equipe?erro=nome");
  revalidatePath("/loja/equipe");
  redirect("/loja/equipe?atualizado=1");
}
