import { redirect } from "next/navigation";
import { connection } from "next/server";
import { getPreviewAccessContext, isPreviewMode } from "@/lib/preview/client";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { requestUnitSelection } from "@/lib/store/active-unit.ts";
import { requireDownloadUnit, unitState } from "@/lib/store/active-unit.mjs";
import { operatorRoleOf } from "@/lib/operator/permissions";
import { operatorFunction } from "@/lib/operator/function-roles";
import { isYearEndMaintenanceActive, isYearEndMaintenanceAdminMembership } from "@/lib/maintenance/year-end";

export type Membership = {
  role: "operator" | "store_admin" | "store_staff" | "field_agent";
  store_id: string | null;
  active: boolean;
  /** Operators only: admin, analyst or finance (see lib/operator/permissions). */
  operator_role?: "admin" | "analyst" | "finance" | null;
  /** Store staff only: gerente, vendedor or caixa (null = gerente). See lib/store/permissions. */
  staff_profile?: "gerente" | "vendedor" | "caixa" | null;
  /** Store staff only: per-member adjustments over the profile ({} = profile default). */
  staff_permissions?: import("@/lib/store/permissions").StaffPermissions | null;
  /** Optional name configured by the store owner for this member. */
  display_name?: string | null;
};

/** Which unit (store) the request works on; see requireStore for the choice screen. Preview and single-unit accounts: always selected. */
export type UnitState = { selected: boolean; multi: boolean; needsChoice: boolean };
const SINGLE_UNIT: UnitState = { selected: true, multi: false, needsChoice: false };

export async function getAccessContext(previewRoles?: Membership["role"][], options?: {
  allowPendingAccessTerms?: boolean;
  allowScopedPasswordSetup?: boolean;
  activeTermsUnit?: string;
}) {
  // Access depends on the request session; never prerender it, even when the build has no Supabase env.
  await connection();
  const preview = await isPreviewMode();
  if (isYearEndMaintenanceActive() && preview) redirect("/recesso");
  if (preview) return { ...(await getPreviewAccessContext(previewRoles)), unit: SINGLE_UNIT, operatorFunction: null };
  const passwordSetupQuery = options?.allowScopedPasswordSetup ? "?senha=1" : "";
  const activeTermsUnit = options?.allowPendingAccessTerms ? options.activeTermsUnit : undefined;
  let client = await createSupabaseServerClient(activeTermsUnit ? { unit: activeTermsUnit } : undefined);
  if (!client) return null;

  const { data: { user }, error: userError } = await client.auth.getUser();
  if (userError || !user) return null;

  const { data: membership, error: membershipError } = await client
    .from("user_memberships")
    .select("role, store_id, active, operator_role, staff_profile, staff_permissions, display_name")
    .eq("user_id", user.id)
    .maybeSingle();
  const maintenanceMembership = membershipError ? null : membership;
  if (isYearEndMaintenanceActive() && !isYearEndMaintenanceAdminMembership(maintenanceMembership)) redirect("/recesso");

  // Two-factor: with a verified factor, only a session confirmed by the code (aal2) gets access.
  // The database enforces the same rule (private.mfa_satisfied) for direct API calls.
  const mfaEnabled = (user.factors ?? []).some((factor) => factor.status === "verified");
  if (mfaEnabled) {
    const { data: level } = await client.auth.mfa.getAuthenticatorAssuranceLevel();
    if (level?.currentLevel !== "aal2") redirect(`/entrar/verificar${passwordSetupQuery}`);
  }

  if (!membershipError && membership?.active && membership.role === "operator_function") {
    if (!mfaEnabled && options?.allowScopedPasswordSetup) {
      return { client, user, mfaEnabled, membership: null, unit: SINGLE_UNIT, operatorFunction: null, scopedPasswordSetup: true as const };
    }
    if (!mfaEnabled) redirect("/entrar/ativar");
    const { data, error } = await client.rpc("operator_function_profile");
    const profile = data as { function?: unknown; needs_mfa?: unknown; terms_required?: unknown } | null;
    const scopedRole = !error && profile?.needs_mfa === false && typeof profile.terms_required === "boolean" ? operatorFunction(profile.function) : null;
    if (scopedRole && !options?.allowPendingAccessTerms && profile?.terms_required === true) redirect("/entrar/termo-de-acesso");
    return { client, user, mfaEnabled, membership: null, unit: SINGLE_UNIT, operatorFunction: scopedRole };
  }
  let effective = membershipError || !membership ? null : membership as Membership;
  if (effective && !["operator", "store_admin", "store_staff", "field_agent"].includes(effective.role)) effective = null;
  if (effective?.role === "operator" && !operatorRoleOf(effective)) effective = null;
  if (effective?.active && effective.role === "operator" && !mfaEnabled) redirect(`/entrar/ativar${passwordSetupQuery}`);
  let unit = SINGLE_UNIT;
  if (effective?.active && (effective.role === "store_admin" || effective.role === "store_staff")) {
    if (!mfaEnabled) {
      const { data: required, error } = await client.rpc("store_owner_mfa_required");
      if (error || typeof required !== "boolean") redirect("/entrar?erro=configuracao");
      if (required) redirect(`/entrar/ativar${passwordSetupQuery}`);
    }
    // The database decides the unit of this request (the same rule its policies use) and the server mirrors it:
    // role, profile and permissions are the ones the user has in THAT unit.
    const { requested, explicit, download } = activeTermsUnit
      ? { requested: activeTermsUnit, explicit: true, download: false } : await requestUnitSelection();
    let { data: rows } = await client.rpc("current_unit");
    if (!explicit && requested && rows?.[0] && !rows[0].store_id && Number(rows[0].units) <= 1) {
      // Recover a stale cookie on a fresh load. An explicit tab request always stays on that unit.
      client = (await createSupabaseServerClient({ unit: null }))!;
      ({ data: rows } = await client.rpc("current_unit"));
    }
    if (download && requireDownloadUnit(explicit, Number(rows?.[0]?.units))) {
      // A shared cookie cannot authorize a multi-unit file request by itself.
      client = (await createSupabaseServerClient({ unit: "invalid" }))!;
      rows = [];
    }
    const row = rows?.[0];
    unit = unitState({ requested, row });
    if (!row?.store_id) {
      // A denied or unavailable unit cannot fall back to the underlying membership for actions.
      effective = { ...effective, store_id: null };
    } else {
      effective = {
        ...effective,
        store_id: row.store_id,
        role: row.role as Membership["role"],
        staff_profile: row.staff_profile as Membership["staff_profile"],
        staff_permissions: row.staff_permissions as Membership["staff_permissions"],
      };
    }
  }

  if (!options?.allowPendingAccessTerms && effective?.active && (
    effective.role === "operator" || ((effective.role === "store_admin" || effective.role === "store_staff") && effective.store_id && !unit.needsChoice)
  )) {
    const { data, error } = await client.rpc("store_access_terms_required");
    if (error || data !== false) {
      const params = new URLSearchParams();
      if (effective.store_id) params.set("unidade", effective.store_id);
      if (error || data !== true) params.set("erro", "consulta");
      redirect(`/entrar/termo-de-acesso${params.size ? `?${params}` : ""}`);
    }
  }

  return { client, user, mfaEnabled, membership: effective, unit, operatorFunction: null };
}

export async function requireRole(roles: Membership["role"][], access?: Awaited<ReturnType<typeof getAccessContext>>) {
  const context = access === undefined ? await getAccessContext(roles) : access;
  if (!context) redirect("/entrar");
  if (!context.membership?.active) redirect("/acesso-negado");
  if (!roles.includes(context.membership.role)) redirect("/inicio");
  return { ...context, membership: context.membership };
}
