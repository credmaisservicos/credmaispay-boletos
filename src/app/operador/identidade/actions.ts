"use server";

import type { SupabaseClient } from "@supabase/supabase-js";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/auth/access";
import { CONTRACT_IDENTITY_ARTIFACTS, CONTRACT_IDENTITY_BUCKET, CONTRACT_IDENTITY_ID } from "@/lib/identity/contract-capture";
import { operatorCan } from "@/lib/operator/permissions";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export async function reviewContractIdentity(form: FormData) {
  const { client, membership } = await requireRole(["operator"]);
  if (!operatorCan(membership.operator_role, "credit")) redirect("/acesso-negado");
  const id = String(form.get("id") ?? "");
  const decision = form.get("decision");
  const reason = String(form.get("reason") ?? "").trim();
  if (!CONTRACT_IDENTITY_ID.test(id) || (decision !== "approved" && decision !== "retry") ||
      (decision === "approved" && form.get("attested") !== "yes") || reason.length < 5 || reason.length > 300) {
    redirect("/operador/identidade?resultado=invalid");
  }
  const reviewer: SupabaseClient = client;
  const { data, error } = await reviewer.rpc("review_contract_identity", { p_id: id, p_decision: decision, p_reason: reason });
  if (!error && (data === "approved" || data === "retry")) {
    const admin = createSupabaseAdminClient();
    await admin?.storage.from(CONTRACT_IDENTITY_BUCKET).remove(CONTRACT_IDENTITY_ARTIFACTS.map((file) => `${id}/${file}`)).catch(() => null);
  }
  redirect(`/operador/identidade?resultado=${encodeURIComponent(error ? "unavailable" : data ?? "unavailable")}`);
}
