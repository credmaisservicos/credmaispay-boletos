"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getAccessContext } from "@/lib/auth/access";
import { requireFreshMfa } from "@/lib/auth/step-up";
import { findOrInviteUser } from "@/lib/auth/invite";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { isPreviewMode } from "@/lib/preview/client";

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
export type OperatorInviteState = { message?: string; values?: Record<string, string> };
export async function inviteOperator(_previous: OperatorInviteState, formData: FormData): Promise<OperatorInviteState> {
  const context = await requireAdmin();
  const values = { email: String(formData.get("email") ?? ""), operator_role: String(formData.get("operator_role") ?? "") };
  const email = z.email().safeParse(field(formData, "email").toLowerCase());
  const role = roleSchema.safeParse(field(formData, "operator_role"));
  if (!email.success || !role.success) return { values, message: "Confira o e-mail e o papel escolhido." };
  if (await isPreviewMode()) return { values, message: "Pré-visualização: convites não são enviados." };
  const { data: mfaRequired, error: mfaError } = await context.client.rpc("operator_mfa_required");
  if (mfaError || mfaRequired === true) return { values, message: "Ative a verificacao em duas etapas antes de convidar outra pessoa." };
  await requireFreshMfa(context.client, "/operador/equipe");
  const admin = createSupabaseAdminClient();
  if (!admin) return { values, message: "Convites não estão disponíveis no momento. Os dados foram mantidos." };
  const invited = await findOrInviteUser(admin, email.data, "operator");
  if (!invited.ok) return { values, message: invited.reason === "email" ? "Não foi possível enviar o convite por e-mail. Tente novamente." : "Não foi possível adicionar esta pessoa. Os dados foram mantidos." };
  const { error } = await context.client.rpc("assign_operator", { p_user_id: invited.userId, p_operator_role: role.data });
  if (error) return { values, message: error.code === "23505" ? "Este e-mail já é usuário de uma loja. Use outro e-mail para o operador." : "Não foi possível adicionar esta pessoa. Os dados foram mantidos." };
  revalidatePath("/operador/equipe");
  const query = new URLSearchParams({ convite: "1" });
  const view = field(formData, "filtro");
  if (["ativos", "desativados", "todos"].includes(view)) query.set("filtro", view);
  redirect(`/operador/equipe?${query}`);
}

/** Admin changes the role or access of an operator (the last active admin cannot be removed). */
export async function setOperatorAccess(formData: FormData) {
  const context = await requireAdmin();
  const userId = z.uuid().safeParse(field(formData, "user_id"));
  const role = roleSchema.safeParse(field(formData, "operator_role"));
  if (!userId.success || !role.success) redirect("/operador/equipe?erro=dados");
  await requireFreshMfa(context.client, "/operador/equipe");
  const { error } = await context.client.rpc("set_operator_access", { p_user_id: userId.data, p_operator_role: role.data, p_active: field(formData, "active") === "true" });
  if (error) redirect(`/operador/equipe?erro=${error.code === "22023" ? "ultimo-admin" : "alterar"}`);
  revalidatePath("/operador/equipe");
  redirect("/operador/equipe?atualizado=1");
}
