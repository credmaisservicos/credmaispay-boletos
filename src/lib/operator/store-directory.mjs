import { queryText } from "../ui/search-params.mjs";

const directory = "/operador/lojas";
const storeFilters = new Set(["atencao", "bloqueadas", "semconta", "incompleto", "vencido", "semvendas", "inativas"]);

export const STORE_DIRECTORY_ORDER = {
  nome: "Nome",
  atencao: "Mais alertas",
  vendido: "Mais vendido (30 dias)",
  atraso: "Maior atraso",
  abertas: "Mais solicitações abertas",
};

/** @param {string | null | undefined} value */
export function normalizeStoreDirectorySearch(value) {
  return (value ?? "").trim().toLocaleLowerCase("pt-BR").normalize("NFD").replace(/\p{Diacritic}/gu, "");
}

/** @param {string | null | undefined} value */
export function normalizeStoreDocumentSearch(value) {
  return (value ?? "").replace(/\D/g, "");
}

/** @param {{active: boolean, parent_store_id?: string | null, segment?: string | null, payout_method?: string | null, payout_destination?: string | null, payout_pix_key_type?: string | null} | null | undefined} store */
export function canInviteStoreBranch(store) {
  return Boolean(store?.active && !store.parent_store_id && store.segment === "otica"
    && store.payout_method === "pix" && store.payout_destination?.trim() && store.payout_pix_key_type);
}

/**
 * Keep the matrix visible as context when only a branch matches. Group order follows the
 * first matching store, and each branch retains its position relative to its siblings.
 * @template {{id: string, parent_store_id?: string | null}} T
 * @param {T[]} stores
 * @param {T[]} matches
 */
export function groupStoreDirectory(stores, matches) {
  const roots = new Map(stores.filter(store => !store.parent_store_id).map(store => [store.id, store]));
  const branchCounts = new Map();
  for (const store of stores) {
    if (store.parent_store_id) branchCounts.set(store.parent_store_id, (branchCounts.get(store.parent_store_id) ?? 0) + 1);
  }
  const matchedIds = new Set(matches.map(store => store.id));
  /** @type {Map<string, {root: T, rootMatches: boolean, branchCount: number, branches: T[]}>} */
  const groups = new Map();
  for (const store of matches) {
    const parent = store.parent_store_id ? roots.get(store.parent_store_id) : undefined;
    const root = parent ?? store;
    let group = groups.get(root.id);
    if (!group) {
      group = { root, rootMatches: matchedIds.has(root.id), branchCount: roots.has(root.id) ? branchCounts.get(root.id) ?? 0 : 0, branches: [] };
      groups.set(root.id, group);
    }
    if (parent) group.branches.push(store);
  }
  return [...groups.values()];
}

/** @param {unknown} value */
export function storeDirectoryQuery(value) {
  if (typeof value !== "string" || value.length > 1200 || /^(\/|[a-z][\w+.-]*:)/i.test(value.trimStart())) return undefined;
  const source = new URLSearchParams(value);
  /** @param {string} key */
  const single = (key) => source.getAll(key).length === 1 ? source.get(key) ?? "" : "";
  const params = new URLSearchParams();
  const q = queryText(single("q"));
  const filter = single("filtro");
  const order = single("ordem");
  if (q) params.set("q", q);
  if (storeFilters.has(filter)) params.set("filtro", filter);
  if (order !== "nome" && Object.hasOwn(STORE_DIRECTORY_ORDER, order)) params.set("ordem", order);
  const page = Number(single("pagina"));
  if (Number.isSafeInteger(page) && page > 1 && page <= 1_000_000) params.set("pagina", String(page));
  return params.toString();
}

/** @param {unknown} value @param {string} [storeId] */
export function storeDirectoryHref(value, storeId) {
  const query = storeDirectoryQuery(value);
  if (query === undefined) return directory;
  const params = new URLSearchParams(query);
  if (storeId) params.set("previa", storeId);
  return params.size ? `${directory}?${params}` : directory;
}

/** @param {string} storeId @param {Record<string, string | undefined>} [query] @param {string} [hash] */
export function operatorStoreHref(storeId, query = {}, hash = "") {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined) params.set(key, value);
  }
  return `${directory}/${storeId}${params.size ? `?${params}` : ""}${hash}`;
}

/** @param {string} storeId @param {string} [voltar] */
export function operatorStoreRegistrationHref(storeId, voltar) {
  const query = voltar === undefined ? "" : `?${new URLSearchParams({ voltar })}`;
  return `${operatorStoreHref(storeId)}/cadastro${query}`;
}
