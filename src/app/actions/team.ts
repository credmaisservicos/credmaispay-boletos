"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getAccessContext } from "@/lib/auth/access";
import { findOrInviteUser } from "@/lib/auth/invite";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

const field = (formData: FormData, key: string) => {
  const item = formData.get(key);
  return typeof item === "string" ? item.trim() : "";
};

async function requireStoreAdmin() {
  const context = await getAccessContext(["store_admin"]);
  if (!context?.membership?.active || context.membership.role !== "store_admin" || !context.membership.store_id) redirect("/acesso-negado");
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
  revalidatePath("/loja/equipe");
  redirect("/loja/equipe?convite=1");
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
