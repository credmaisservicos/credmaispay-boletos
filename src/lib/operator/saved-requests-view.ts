import { APPLICATION_GROUPS } from "@/lib/operator/application-list";

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const KEYS = new Set(["filtro", "q", "loja", "comparar", "taxa"]);

/** Keeps saved views of the requests list limited to the query parameters the page understands. */
export function normalizeSavedRequestsView(raw: string): string | null {
  if (raw.length > 1000) return null;
  const normalized = new URLSearchParams();
  const seen = new Set<string>();
  for (const [key, value] of new URLSearchParams(raw)) {
    if (!KEYS.has(key) || seen.has(key)) return null;
    seen.add(key);
    if (key === "filtro") {
      if (!APPLICATION_GROUPS.some((group) => group.key === value)) return null;
      if (value !== "todas") normalized.set(key, value);
    } else if (key === "q") {
      const query = value.trim();
      if (query.length > 100) return null;
      if (query) normalized.set(key, query);
    } else if (key === "loja") {
      if (!UUID.test(value)) return null;
      normalized.set(key, value);
    } else {
      if (value !== "1") return null;
      normalized.set(key, value);
    }
  }
  const query = normalized.toString();
  return query.length <= 300 ? query : null;
}
