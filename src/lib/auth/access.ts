import { redirect } from "next/navigation";
import { connection } from "next/server";
import { getPreviewAccessContext, isPreviewMode } from "@/lib/preview/client";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type Membership = {
  role: "operator" | "store_admin" | "store_staff" | "field_agent";
  store_id: string | null;
  active: boolean;
  /** Operators only: admin, analyst or finance (see lib/operator/permissions). */
  operator_role?: "admin" | "analyst" | "finance" | null;
  /** Store staff only: gerente, vendedor or caixa (null = gerente). See lib/store/permissions. */
  staff_profile?: "gerente" | "vendedor" | "caixa" | null;
  /** Store staff only: per-member adjustments over the profile ({} = profile default). */
  staff_permissions?: Partial<Record<"vender" | "financeiro" | "vendas_sensiveis" | "consultas" | "clientes" | "produtos", boolean>> | null;
};

export async function getAccessContext(previewRoles?: Membership["role"][]) {
  // Access depends on the request session; never prerender it, even when the build has no Supabase env.
  await connection();
  if (await isPreviewMode()) return await getPreviewAccessContext(previewRoles);
  const client = await createSupabaseServerClient();
  if (!client) return null;

  const { data: { user }, error: userError } = await client.auth.getUser();
  if (userError || !user) return null;

  // Two-factor: with a verified factor, only a session confirmed by the code (aal2) gets access.
  // The database enforces the same rule (private.mfa_satisfied) for direct API calls.
  const mfaEnabled = (user.factors ?? []).some((factor) => factor.status === "verified");
  if (mfaEnabled) {
    const { data: level } = await client.auth.mfa.getAuthenticatorAssuranceLevel();
    if (level?.currentLevel !== "aal2") redirect("/entrar/verificar");
  }

  const { data: membership, error: membershipError } = await client
    .from("user_memberships")
    .select("role, store_id, active, operator_role, staff_profile, staff_permissions")
    .eq("user_id", user.id)
    .maybeSingle();

  return {
    client,
    user,
    mfaEnabled,
    membership: membershipError || !membership ? null : membership as Membership,
  };
}

export async function requireRole(roles: Membership["role"][]) {
  const context = await getAccessContext(roles);
  if (!context) redirect("/entrar");
  if (!context.membership?.active) redirect("/acesso-negado");
  if (!roles.includes(context.membership.role)) redirect("/inicio");
  return { ...context, membership: context.membership };
}
