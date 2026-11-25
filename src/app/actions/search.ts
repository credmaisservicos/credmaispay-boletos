"use server";

import { redirect } from "next/navigation";
import { requireRole } from "@/lib/auth/access";
import { storeDirectoryQuery } from "@/lib/operator/store-directory.mjs";
import { documentTerm, sealDocument, sealedParams, sealQuery } from "@/lib/security/document-ref.mjs";

const STORE_ROLES = ["store_admin", "store_staff"] as const;

/**
 * Search box submitted by POST: a full CPF/CNPJ goes to the page as a sealed `ref`, anything else stays as text.
 * The target is one of the known search pages and the role of its panel is checked again here.
 */
export async function submitSearch(formData: FormData) {
  const to = formData.get("to");
  if (typeof to !== "string" || !sealedParams(to)) redirect("/inicio");
  await requireRole(to.startsWith("/operador/") ? ["operator"] : [...STORE_ROLES]);
  const search = new URLSearchParams();
  for (const [key, value] of formData) {
    // Next adds its own $ACTION_* fields to progressively enhanced forms.
    if (key === "to" || key.startsWith("$") || typeof value !== "string") continue;
    if (key === "voltar" && to.startsWith("/operador/lojas/")) {
      const voltar = storeDirectoryQuery(value);
      if (voltar !== undefined) search.set(key, voltar);
      continue;
    }
    if (!value.trim()) continue;
    search.set(key, value.trim().slice(0, 200));
  }
  const query = sealQuery(to, search) ?? search.toString();
  redirect(query ? `${to}?${query}` : to);
}

/** Live search returns a sealed reference after checking the role for the selected panel. */
export async function sealSearchTerm(term: string, area: "store" | "operator" = "store") {
  await requireRole(area === "operator" ? ["operator"] : [...STORE_ROLES]);
  const document = documentTerm(term);
  return document ? sealDocument(document) : null;
}
