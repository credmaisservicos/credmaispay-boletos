import { redirect } from "next/navigation";
import { connection } from "next/server";
import { getPreviewAccessContext, isPreviewMode } from "@/lib/preview/client";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type Membership = {
  role: "operator" | "store_admin" | "store_staff";
  store_id: string | null;
  active: boolean;
};

export async function getAccessContext(previewRoles?: Membership["role"][]) {
  // Access depends on the request session; never prerender it, even when the build has no Supabase env.
  await connection();
  if (isPreviewMode()) return await getPreviewAccessContext(previewRoles);
  const client = await createSupabaseServerClient();
  if (!client) return null;

  const { data: { user }, error: userError } = await client.auth.getUser();
  if (userError || !user) return null;

  const { data: membership, error: membershipError } = await client
    .from("user_memberships")
    .select("role, store_id, active")
    .eq("user_id", user.id)
    .maybeSingle();

  return {
    client,
    user,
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
