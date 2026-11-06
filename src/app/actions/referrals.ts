"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getAccessContext } from "@/lib/auth/access";
import { operatorCan, type OperatorPermission } from "@/lib/operator/permissions";

const field = (formData: FormData, key: string) => {
  const item = formData.get(key);
  return typeof item === "string" ? item.trim() : "";
};

async function requireOperatorWith(permission: OperatorPermission) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator" || !operatorCan(context.membership.operator_role ?? "admin", permission)) redirect("/acesso-negado");
  return context;
}

/** Admin turns "Indique e ganhe" on/off and sets the benefit text (the database checks the same rules). */
export async function saveReferralSettings(formData: FormData) {
  const context = await requireOperatorWith("admin");
  const enabled = formData.get("referral_enabled") === "on";
  const benefit = field(formData, "referral_benefit_text");
  if (benefit.length > 160 || (benefit && benefit.length < 3) || (enabled && !benefit)) redirect("/operador/configuracoes/indicacoes?indicacao=erro");
  const { error } = await context.client.rpc("set_referral_settings", { p_enabled: enabled, p_benefit: benefit });
  if (error) redirect("/operador/configuracoes/indicacoes?indicacao=erro");
  revalidatePath("/operador/configuracoes", "layout");
  redirect("/operador/configuracoes/indicacoes?indicacao=salvo");
}

/** Admin or finance marks the benefit as granted (or cancels the referral); the database writes the audit event. */
export async function setReferralStatus(formData: FormData) {
  const context = await requireOperatorWith("finance");
  const id = z.uuid().safeParse(field(formData, "id"));
  const status = z.enum(["recompensada", "cancelada"]).safeParse(field(formData, "status"));
  const back = `/operador/indicacoes?filtro=${encodeURIComponent(field(formData, "filtro") || "qualificada")}`;
  if (!id.success || !status.success) redirect(`${back}&erro=1`);
  const { error } = await context.client.rpc("set_referral_status", { p_id: id.data, p_status: status.data, p_note: field(formData, "note").slice(0, 300) });
  if (error) redirect(`${back}&erro=1`);
  revalidatePath("/operador/indicacoes");
  redirect(`${back}&salvo=${status.data}`);
}
