"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireRole } from "@/lib/auth/access";
import { isPreviewMode } from "@/lib/preview/client";
import { BRANCH_TEAM_CAPABILITY_KEYS } from "@/lib/store/branch-team-permissions";
import { requireStore } from "@/lib/store/context";

const delegation = z.object({ store: z.uuid(), user: z.uuid(), enabled: z.enum(["yes", "no"]) });

export async function changeBranchTeamDelegation(form: FormData) {
  const { client } = await requireRole(["store_admin", "store_staff"]);
  if (await isPreviewMode()) redirect("/unidades/equipe");
  const input = delegation.safeParse({ store: form.get("store_id"), user: form.get("user_id"), enabled: form.get("enabled") });
  if (!input.success) redirect("/unidades/equipe?gestao=erro#gestao-local");
  const { store, user, enabled } = input.data;
  const { error } = await client.rpc("set_network_branch_team_delegation", { p_store_id: store, p_user_id: user, p_enabled: enabled === "yes" });
  const path = `/unidades/equipe?unidade=${store}`;
  if (error) redirect(`${path}&gestao=erro#gestao-local`);
  revalidatePath("/unidades/equipe");
  revalidatePath("/loja/equipe");
  redirect(`${path}&gestao=${enabled === "yes" ? "autorizada" : "retirada"}#gestao-local`);
}

export async function saveBranchStaffPermissions(form: FormData) {
  const { membership, client, user } = await requireStore();
  if (membership.role !== "store_admin" || await isPreviewMode()) redirect("/loja/equipe?erro=gestao-local");
  const staff = z.uuid().safeParse(form.get("user_id"));
  const selected = z.array(z.enum(BRANCH_TEAM_CAPABILITY_KEYS)).max(BRANCH_TEAM_CAPABILITY_KEYS.length).safeParse(form.getAll("capability"));
  if (!staff.success || staff.data === user.id || !selected.success) redirect("/loja/equipe?erro=gestao-local");
  const permissions = Object.fromEntries(BRANCH_TEAM_CAPABILITY_KEYS.map(key => [key, selected.data.includes(key)]));
  const { error } = await client.rpc("save_delegated_branch_staff_permissions", { p_user_id: staff.data, p_permissions: permissions });
  if (error) redirect("/loja/equipe?erro=gestao-local");
  revalidatePath("/loja/equipe");
  redirect("/loja/equipe?atualizado=1#pessoas");
}
