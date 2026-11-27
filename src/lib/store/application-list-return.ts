const LIST_PATH = "/loja/solicitacoes";
const FICHAS_PATH = "/loja/fichas";
const FILTERS = ["q", "filtro", "de", "ate", "min", "max", "pagina", "quem", "ordem", "loja", "visao", "ref"] as const;
export const FICHAS_FILTERS = [
  { key: "abertas", label: "Para atender" }, { key: "novas", label: "Somente novas" },
  { key: "atendimento", label: "Em atendimento" }, { key: "todas", label: "Todas" },
  { key: "descartadas", label: "Descartadas" },
];

/** The route is fixed. The URL may restore only filters understood by the list page. */
export function applicationListQuery(value: unknown): string {
  if (typeof value !== "string" || value.length > 1800) return "";
  const source = new URLSearchParams(value);
  const filters = new URLSearchParams();
  for (const key of FILTERS) {
    const entry = source.get(key);
    if (entry && entry.length <= 250) filters.set(key, entry);
  }
  return filters.toString();
}

export function applicationListHref(query: string) {
  return query ? `${LIST_PATH}?${query}` : LIST_PATH;
}

export function applicationReturnParam(query: string) {
  return query ? `voltar=${encodeURIComponent(query)}` : "";
}

/** Accept only the filters of Fichas. The caller supplies the existing CPF/CNPJ sealer. */
export function fichasListQuery(value: unknown, sealSearch: (path: string, filters: URLSearchParams) => string | null) {
  if (typeof value !== "string" || value.length > 4096 || /^(\/|[a-z][\w+.-]*:)/i.test(value.trimStart())) return "";
  const source = new URLSearchParams(value);
  const get = (key: string) => source.getAll(key).length === 1 ? source.get(key) : null;
  const filters = new URLSearchParams();
  const status = FICHAS_FILTERS.find((item) => item.key === get("filtro"));
  if (status) filters.set("filtro", status.key);
  const ref = get("ref") ?? "";
  const term = get("q")?.trim().slice(0, 100);
  if (/^[A-Za-z0-9_-]{50,80}$/.test(ref)) filters.set("ref", ref);
  if (term) filters.set("q", term);
  const origin = get("origem")?.trim().slice(0, 100);
  if (origin) filters.set("origem", origin);
  for (const key of ["de", "ate"]) {
    const day = get(key) ?? "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day.startsWith("0000")) continue;
    const date = new Date(`${day}T12:00:00Z`);
    if (Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === day) filters.set(key, day);
  }
  const order = get("ordem");
  if (order === "antigas" || order === "recentes") filters.set("ordem", order);
  const page = get("pagina") ?? "";
  if (/^\d{1,6}$/.test(page) && Number(page) > 1 && Number(page) <= 100_000) filters.set("pagina", String(Number(page)));
  return sealSearch(FICHAS_PATH, filters) ?? filters.toString();
}

export function fichasListHref(query: string, notice?: "erro" | "restaurada" | "lote_atribuido" | "lote_descartado") {
  const params = new URLSearchParams(query);
  if (notice) params.set(notice, "1");
  return params.size ? `${FICHAS_PATH}?${params}` : FICHAS_PATH;
}

export function fichasReturnParam(query: string) {
  return query ? `voltarFichas=${encodeURIComponent(query)}` : "";
}
