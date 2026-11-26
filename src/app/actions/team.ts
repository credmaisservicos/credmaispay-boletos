"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getAccessContext } from "@/lib/auth/access";
import { requireFreshMfa } from "@/lib/auth/step-up";
import { findOrInviteUser } from "@/lib/auth/invite";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { STORE_CAPABILITIES, permissionOverrides } from "@/lib/store/permissions";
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

/** Store admin invites a staff member to their own store. The database forces the staff role. */
export async function inviteStaffMember(formData: FormData) {
  const context = await requireStoreAdmin();
  const email = z.email().safeParse(field(formData, "email").toLowerCase());
  if (!email.success) redirect("/loja/equipe?erro=email");
  if (email.data === context.user.email?.toLowerCase()) redirect("/loja/equipe?erro=propria");
  const admin = createSupabaseAdminClient();
  if (!admin) redirect("/loja/equipe?erro=configuracao");
  const invited = await findOrInviteUser(admin, email.data);
  if (!invited.ok) redirect(`/loja/equipe?erro=${invited.reason === "email" ? "envio" : "convite"}`);
  const { error } = await context.client.rpc("assign_store_staff", { p_user_id: invited.userId });
  if (error) redirect(`/loja/equipe?erro=${error.code === "23505" ? "outra-loja" : "convite"}`);
  // Profile chosen in the invite (never default to full access) and the person's name.
  const profile = z.enum(["gerente", "vendedor", "caixa"]).safeParse(field(formData, "profile"));
  const { error: profileError } = await context.client.rpc("set_store_staff_profile", { p_user_id: invited.userId, p_profile: profile.success ? profile.data : "vendedor" });
  const name = field(formData, "name");
  const { error: nameError } = name ? await context.client.rpc("set_member_display_name", { p_user_id: invited.userId, p_name: name }) : { error: null };
  revalidatePath("/loja/equipe");
  redirect(profileError || nameError ? "/loja/equipe?convite=1&erro=perfil" : "/loja/equipe?convite=1");
}

/** Store admin resends the invite e-mail to a staff member of their own store who never signed in. */
export async function resendStaffInvite(formData: FormData) {
  const context = await requireStoreAdmin();
  const userId = z.uuid().safeParse(field(formData, "user_id"));
  if (!userId.success) redirect("/loja/equipe?erro=usuario");
  // The session-scoped RPC proves the person belongs to this store; never trust the browser UUID alone.
  const storeId = context.membership!.store_id!;
  const { data } = await context.client.rpc("store_member_access", { p_store_id: storeId });
  const member = ((data ?? []) as { user_id: string; email: string; last_sign_in_at: string | null }[]).find((row) => row.user_id === userId.data);
  const { data: membership } = await context.client.from("user_memberships").select("role, active").eq("user_id", userId.data).eq("store_id", storeId).maybeSingle();
  if (!member || member.last_sign_in_at || membership?.role !== "store_staff" || !membership.active) redirect("/loja/equipe?erro=reenvio");
  const admin = createSupabaseAdminClient();
  if (!admin) redirect("/loja/equipe?erro=configuracao");
  const appUrl = (process.env.STORE_HOST ? `https://${process.env.STORE_HOST}` : process.env.APP_URL)?.replace(/\/+$/, "") || "https://crediario.sejacredmais.com";
  const { error } = await admin.auth.admin.inviteUserByEmail(member.email, { redirectTo: `${appUrl}/auth/confirm` });
  if (error) redirect("/loja/equipe?erro=envio");
  redirect("/loja/equipe?convite=1");
}

/** Store admin activates or deactivates a staff member of their own store (never an admin). */
/** Store admin sets the staff profile (gerente, vendedor, caixa); the database enforces it. */
export async function setStaffProfile(formData: FormData) {
  const context = await requireStoreAdmin();
  const userId = z.uuid().safeParse(field(formData, "user_id"));
  const profile = field(formData, "profile");
  if (!userId.success || !["gerente", "vendedor", "caixa"].includes(profile)) redirect("/loja/equipe?erro=usuario");
  const { error } = await context.client.rpc("set_store_staff_profile", { p_user_id: userId.data, p_profile: profile });
  if (error) redirect("/loja/equipe?erro=usuario");
  revalidatePath("/loja/equipe");
  redirect("/loja/equipe?atualizado=1");
}

/**
 * Store admin turns single permissions on or off for a staff member of their own store. Only the values that
 * differ from the profile are saved; the database checks the store, the role and that it is not the admin.
 */
export async function setStaffPermissions(formData: FormData) {
  const context = await requireStoreAdmin();
  const userId = z.uuid().safeParse(field(formData, "user_id"));
  if (!userId.success || userId.data === context.user.id) redirect("/loja/equipe?erro=usuario");
  const chosen = new Set(formData.getAll("capability").filter((item): item is string => typeof item === "string"));
  // The profile comes from this store's row (session + RLS), never from the form.
  const { data: member } = await context.client.from("user_memberships").select("role, staff_profile").eq("user_id", userId.data).eq("store_id", context.membership!.store_id!).maybeSingle();
  if (member?.role !== "store_staff") redirect("/loja/equipe?erro=usuario");
  const overrides = permissionOverrides(member.staff_profile, Object.fromEntries(STORE_CAPABILITIES.map(({ key }) => [key, chosen.has(key)])));
  const { error } = await context.client.rpc("set_store_staff_permissions", { p_user_id: userId.data, p_permissions: overrides });
  if (error) redirect("/loja/equipe?erro=permissoes");
  revalidatePath("/loja/equipe");
  redirect("/loja/equipe?atualizado=1");
}

/** Store admin clears the adjustments of a staff member: back to the profile defaults. */
export async function resetStaffPermissions(formData: FormData) {
  const context = await requireStoreAdmin();
  const userId = z.uuid().safeParse(field(formData, "user_id"));
  if (!userId.success || userId.data === context.user.id) redirect("/loja/equipe?erro=usuario");
  const { error } = await context.client.rpc("set_store_staff_permissions", { p_user_id: userId.data, p_permissions: {} });
  if (error) redirect("/loja/equipe?erro=permissoes");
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
