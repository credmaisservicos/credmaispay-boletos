"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { findOrInviteUser } from "@/lib/auth/invite";
import { requireFreshMfa } from "@/lib/auth/step-up";
import { requireOperatorPermission } from "@/lib/operator/context";
import { operatorFunction } from "@/lib/operator/function-roles";
import { isPreviewMode } from "@/lib/preview/client";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

const path = "/operador/equipe/funcoes";

export async function inviteOperatorFunction(form: FormData) {
  const { client } = await requireOperatorPermission("admin");
  const email = z.email().safeParse(String(form.get("email") ?? "").trim().toLowerCase());
  const role = operatorFunction(form.get("funcao"));
  if (!email.success || !role) redirect(`${path}?erro=dados`);
  if (await isPreviewMode()) redirect(`${path}?erro=previa`);
  await requireFreshMfa(client, path);
  const admin = createSupabaseAdminClient();
  if (!admin) redirect(`${path}?erro=convite`);
  const invited = await findOrInviteUser(admin, email.data, "operator");
  if (!invited.ok) redirect(`${path}?erro=convite`);
  const { data, error } = await client.rpc("set_operator_function_access", { p_user_id: invited.userId, p_function: role, p_active: true });
  if (error || data !== true) redirect(`${path}?erro=${error?.code === "23505" ? "vinculo" : "convite"}`);
  redirect(`${path}?salvo=1`);
}

export async function changeOperatorFunction(form: FormData) {
  const { client } = await requireOperatorPermission("admin");
  const user = z.uuid().safeParse(form.get("user_id"));
  const role = operatorFunction(form.get("funcao"));
  const active = form.get("ativo");
  if (!user.success || !role || (active !== "sim" && active !== "nao")) redirect(`${path}?erro=dados`);
  if (await isPreviewMode()) redirect(`${path}?erro=previa`);
  await requireFreshMfa(client, path);
  const { data, error } = await client.rpc("set_operator_function_access", { p_user_id: user.data, p_function: role, p_active: active === "sim" });
  redirect(`${path}?${error || data !== true ? "erro=alteracao" : "salvo=1"}`);
}
