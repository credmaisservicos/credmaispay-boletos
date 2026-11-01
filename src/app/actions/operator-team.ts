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
const roleSchema = z.enum(["admin", "analyst", "finance"]);

async function requireAdmin() {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator" || context.membership.operator_role !== "admin") redirect("/acesso-negado");
  return context;
}

/** Admin invites (or reuses) an account as operator with a role. The database re-checks admin. */
export async function inviteOperator(formData: FormData) {
  const context = await requireAdmin();
  const email = z.email().safeParse(field(formData, "email").toLowerCase());
  const role = roleSchema.safeParse(field(formData, "operator_role"));
  if (!email.success || !role.success) redirect("/operador/equipe?erro=dados");
  const admin = createSupabaseAdminClient();
  if (!admin) redirect("/operador/equipe?erro=configuracao");
  const invited = await findOrInviteUser(admin, email.data, "operator");
  if (!invited.ok) redirect(`/operador/equipe?erro=${invited.reason === "email" ? "envio" : "convite"}`);
  const { error } = await context.client.rpc("assign_operator", { p_user_id: invited.userId, p_operator_role: role.data });
  if (error) redirect(`/operador/equipe?erro=${error.code === "23505" ? "loja" : "convite"}`);
  revalidatePath("/operador/equipe");
  redirect("/operador/equipe?convite=1");
}

/** Admin changes the role or access of an operator (the last active admin cannot be removed). */
export async function setOperatorAccess(formData: FormData) {
  const context = await requireAdmin();
  const userId = z.uuid().safeParse(field(formData, "user_id"));
  const role = roleSchema.safeParse(field(formData, "operator_role"));
  if (!userId.success || !role.success) redirect("/operador/equipe?erro=dados");
  const { error } = await context.client.rpc("set_operator_access", { p_user_id: userId.data, p_operator_role: role.data, p_active: field(formData, "active") === "true" });
  if (error) redirect(`/operador/equipe?erro=${error.code === "22023" ? "ultimo-admin" : "alterar"}`);
  revalidatePath("/operador/equipe");
  redirect("/operador/equipe?atualizado=1");
}
