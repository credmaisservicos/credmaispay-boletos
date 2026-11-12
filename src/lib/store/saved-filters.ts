import { normalizeCustomerTag } from "./customer-tags.ts";

export type StoreFilterScope = "solicitacoes" | "clientes";
export const MAX_STORE_SAVED_FILTERS = 12;

// Only the query keys each list page reads; the page validates every value again when it opens.
const KEYS: Record<StoreFilterScope, Set<string>> = {
  solicitacoes: new Set(["filtro", "q", "de", "ate", "min", "max", "quem", "ordem", "loja"]),
  clientes: new Set(["filtro", "q", "bairro", "valor", "etiqueta"]),
};
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MONEY = /^\d{1,9}([.,]\d{1,2})?$/;
const SLUG = /^[a-z_]{1,30}$/;

export const isStoreFilterScope = (value: unknown): value is StoreFilterScope => value === "solicitacoes" || value === "clientes";

function cleanValue(key: string, raw: string): string | null {
  const value = raw.trim();
  if (key === "q" || key === "bairro") return value.length <= 100 ? value : null;
  if (key === "etiqueta") return value ? normalizeCustomerTag(value) : "";
  if (key === "filtro" || key === "ordem") return SLUG.test(value) ? value : null;
  if (key === "de" || key === "ate") return DAY.test(value) ? value : null;
  if (key === "min" || key === "max" || key === "valor") return MONEY.test(value) ? value : null;
  if (key === "quem") return value === "eu" || UUID.test(value) ? value : null;
  if (key === "loja") return value === "1" ? value : null;
  return null;
}

/** Normalized query string of a saved store list filter, or null when a key is unknown, repeated or invalid. */
export function normalizeStoreSavedFilter(scope: StoreFilterScope, raw: string): string | null {
  if (!isStoreFilterScope(scope) || typeof raw !== "string" || raw.length > 1000) return null;
  const normalized = new URLSearchParams();
  const seen = new Set<string>();
  for (const [key, value] of new URLSearchParams(raw)) {
    if (!KEYS[scope].has(key) || seen.has(key)) return null;
    seen.add(key);
    const clean = cleanValue(key, value);
    if (clean === null) return null;
    if (clean) normalized.set(key, clean);
  }
  const query = normalized.toString();
  return query.length <= 300 ? query : null;
}
