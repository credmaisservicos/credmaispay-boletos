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
