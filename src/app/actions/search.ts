"use server";

import { redirect } from "next/navigation";
import { requireRole } from "@/lib/auth/access";
import { documentTerm, sealDocument, sealQuery, SEALED_PARAMS } from "@/lib/security/document-ref.mjs";

const STORE_ROLES = ["store_admin", "store_staff"] as const;

/**
 * Search box submitted by POST: a full CPF/CNPJ goes to the page as a sealed `ref`, anything else stays as text.
 * The target is one of the known search pages and the role of its panel is checked again here.
 */
export async function submitSearch(formData: FormData) {
  const to = formData.get("to");
  if (typeof to !== "string" || !Object.hasOwn(SEALED_PARAMS, to)) redirect("/inicio");
  await requireRole(to.startsWith("/operador/") ? ["operator"] : [...STORE_ROLES]);
  const search = new URLSearchParams();
  for (const [key, value] of formData) {
    // Next adds its own $ACTION_* fields to progressively enhanced forms.
    if (key === "to" || key.startsWith("$") || typeof value !== "string" || !value.trim()) continue;
    search.set(key, value.trim().slice(0, 200));
  }
  const query = sealQuery(to, search) ?? search.toString();
  redirect(query ? `${to}?${query}` : to);
}

/** Live search of the store: the sealed reference of a typed CPF/CNPJ, null for any other term. */
export async function sealSearchTerm(term: string) {
  await requireRole([...STORE_ROLES]);
  const document = documentTerm(term);
  return document ? sealDocument(document) : null;
}
