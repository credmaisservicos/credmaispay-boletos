"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { getAccessContext } from "@/lib/auth/access";
import { isPreviewMode } from "@/lib/preview/client";

const consent = "/entrar/termo-de-acesso";

export async function acceptStoreAccessTerms(form: FormData) {
  const unit = z.uuid().safeParse(form.get("unidade"));
  const document = z.uuid().safeParse(form.get("documento"));
  const sha = z.string().regex(/^[0-9a-f]{64}$/).safeParse(form.get("sha256"));
  const errorPath = `${consent}?erro=aceite${unit.success ? `&unidade=${unit.data}` : ""}`;
  if (await isPreviewMode()) redirect("/inicio");
  if (!document.success || !sha.success || form.get("aceite") !== "sim") redirect(errorPath);
  const access = await getAccessContext(undefined, { allowPendingAccessTerms: true, activeTermsUnit: unit.success ? unit.data : undefined });
  if (!access?.membership?.active) redirect("/entrar");
  if (!["operator", "store_admin", "store_staff"].includes(access.membership.role)) redirect("/inicio");
  if ((unit.success && access.membership.store_id !== unit.data) || (!unit.success && access.membership.role !== "operator")) redirect(errorPath);
  const { data, error } = await access.client.rpc("accept_store_access_terms", {
    p_document_id: document.data, p_rendered_sha256: sha.data,
  });
  redirect(!error && data === true ? "/inicio" : errorPath);
}
