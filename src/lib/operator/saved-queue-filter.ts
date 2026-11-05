import { parseMoneyCents } from "@/lib/ui/money";

const FILTERS = new Set(["todos", "na-loja", "aguardando", "em-analise", "informacao"]);
const ORDERS = new Set(["espera", "maior", "menor", "recentes"]);
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const KEYS = new Set(["filtro", "q", "loja", "min", "max", "minhas", "ordem"]);

/** Keeps saved links limited to the queue filters the page understands. */
export function normalizeSavedQueueFilter(raw: string): string | null {
  if (raw.length > 1000) return null;

  const input = new URLSearchParams(raw);
  const normalized = new URLSearchParams();
  const seen = new Set<string>();

  for (const [key, value] of input) {
    if (!KEYS.has(key) || seen.has(key)) return null;
    seen.add(key);

    if (key === "filtro") {
      if (!FILTERS.has(value)) return null;
      if (value !== "todos") normalized.set(key, value);
    } else if (key === "q") {
      const query = value.trim();
      if (query.length > 100) return null;
      if (query) normalized.set(key, query);
    } else if (key === "loja") {
      if (!UUID.test(value)) return null;
      normalized.set(key, value);
    } else if (key === "min" || key === "max") {
      if (value.length > 20 || !Number.isFinite(parseMoneyCents(value))) return null;
      normalized.set(key, value);
    } else if (key === "minhas") {
      if (value !== "1") return null;
      normalized.set(key, value);
    } else {
      if (!ORDERS.has(value)) return null;
      if (value !== "espera") normalized.set(key, value);
    }
  }

  const query = normalized.toString();
  return query.length <= 300 ? query : null;
}
