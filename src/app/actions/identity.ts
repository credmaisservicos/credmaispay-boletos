"use server";

import { z } from "zod";
import { getAccessContext } from "@/lib/auth/access";
import { newCaptureToken } from "@/lib/identity/capture";
import { operatorCan } from "@/lib/operator/permissions";
import { storeCan } from "@/lib/store/permissions";

export type IdentityLinkState = { message?: string; url?: string; expiresAt?: string };

/**
 * Issues the customer's capture link for one proposal. Operator (credit) or owner/staff of the proposal's unit; the
 * database checks the role and the unit again. The token is returned once; only its hash is stored.
 */
export async function createIdentityLink(_previous: IdentityLinkState, formData: FormData): Promise<IdentityLinkState> {
  const context = await getAccessContext();
  if (!context?.membership?.active) return { message: "Sessão expirada. Entre novamente." };
  const { role, operator_role } = context.membership;
  const allowed = role === "operator" ? operatorCan(operator_role ?? "admin", "credit")
    : Boolean(context.membership.store_id) && storeCan(context.membership, "propostas_ler")
      && storeCan(context.membership, "documentos_ler") && storeCan(context.membership, "propostas_complementar");
  if (!allowed) return { message: "Você não tem permissão para gerar este link." };
  const applicationId = z.uuid().safeParse(formData.get("application_id"));
  if (!applicationId.success) return { message: "Proposta inválida." };

  const { token, hash } = newCaptureToken();
  const { data, error } = await context.client.rpc("create_identity_capture", { p_application_id: applicationId.data, p_token_hash: hash });
  if (error) {
    if (error.code === "55000") return { message: "A proposta precisa estar enviada e ter a foto do documento de identidade (JPG ou PNG)." };
    return { message: "Não foi possível gerar o link." };
  }
  const base = (process.env.STORE_HOST ? `https://${process.env.STORE_HOST}` : process.env.APP_URL ?? "").replace(/\/+$/, "");
  return { url: `${base}/identidade/${token}`, expiresAt: typeof data === "string" ? data : undefined };
}
