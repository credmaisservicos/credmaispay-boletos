"use server";

import type { SupabaseClient } from "@supabase/supabase-js";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/auth/access";
import { CONTRACT_IDENTITY_ARTIFACTS, CONTRACT_IDENTITY_BUCKET, CONTRACT_IDENTITY_ID } from "@/lib/identity/contract-capture";
import { contractDocumentOcrEnabled, readDocumentCpf, type ContractDocumentOcrState } from "@/lib/identity/contract-document-ocr";
import { operatorCan } from "@/lib/operator/permissions";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export async function readContractIdentityDocument(_state: ContractDocumentOcrState, form: FormData): Promise<ContractDocumentOcrState> {
  const { client, membership } = await requireRole(["operator"]);
  if (!operatorCan(membership.operator_role, "credit")) redirect("/acesso-negado");
  const id = form.get("id");
  if (!contractDocumentOcrEnabled() || typeof id !== "string" || !CONTRACT_IDENTITY_ID.test(id)) return { status: "unavailable" };

  const admin = createSupabaseAdminClient();
  if (!admin) return { status: "unavailable" };
  try {
    const reviewer: SupabaseClient = client;
    const { data, error } = await reviewer.rpc("reserve_contract_identity_document_ocr", { p_id: id });
    if (error || !data || typeof data.cpf !== "string" || typeof data.front_sha256 !== "string") return { status: "unavailable" };
    const bucket = admin.storage.from(CONTRACT_IDENTITY_BUCKET);
    const front = await bucket.download(`${id}/document`);
    if (front.error || !front.data) return { status: "unavailable" };
    const pages = [{ data: front.data, sha256: data.front_sha256 }];
    if (typeof data.back_sha256 === "string") {
      const back = await bucket.download(`${id}/document-back`);
      if (back.error || !back.data) return { status: "unavailable" };
      pages.push({ data: back.data, sha256: data.back_sha256 });
    }
    return await readDocumentCpf(pages, data.cpf);
  } catch {
    return { status: "unavailable" };
  }
}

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
