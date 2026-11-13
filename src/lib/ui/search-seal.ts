import { documentTerm } from "@/lib/security/document-term.mjs";
import { hasPreviewBrowserMarker } from "@/lib/preview/policy.mjs";

/**
 * How a typed search term may travel in the URL: plain text, or the sealed `ref` of a full CPF/CNPJ.
 * A document that could not be sealed is `failed`: it never falls back to readable text (the read-only demo is the only exception).
 */
export async function termForUrl(value: string, seal: (term: string) => Promise<string | null>, cookies = typeof document === "undefined" ? "" : document.cookie): Promise<{ text: string } | { ref: string } | { failed: true }> {
  if (!documentTerm(value)) return { text: value };
  const ref = await seal(value).catch(() => null);
  if (ref) return { ref };
  return hasPreviewBrowserMarker(cookies) ? { text: value } : { failed: true };
}
