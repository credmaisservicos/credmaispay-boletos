import { queryText } from "@/lib/ui/search-params.mjs";
import { storeListPage } from "@/lib/store/list-filters";

export const PERFORMANCE_PERIODS = [
  { key: "mes", label: "Este mês" }, { key: "30", label: "30 dias" },
  { key: "90", label: "90 dias" }, { key: "anterior", label: "Mês passado" },
];
export const PERFORMANCE_SORTS = [
  { key: "valor", label: "Valor vendido" }, { key: "vendas", label: "Quantidade de vendas" },
  { key: "enviadas", label: "Solicitações enviadas" }, { key: "nome", label: "Nome" },
];

export function readPerformanceFilters(params: { periodo?: string; q?: string; ordem?: string; pagina?: string }) {
  return {
    period: PERFORMANCE_PERIODS.find(item => item.key === params.periodo)?.key ?? "mes",
    term: queryText(params.q),
    sort: PERFORMANCE_SORTS.find(item => item.key === params.ordem)?.key ?? "valor",
    page: storeListPage(params.pagina),
  };
}

export function performanceHref(filters: ReturnType<typeof readPerformanceFilters>) {
  const query = new URLSearchParams();
  if (filters.period !== "mes") query.set("periodo", filters.period);
  if (filters.term) query.set("q", filters.term);
  if (filters.sort !== "valor") query.set("ordem", filters.sort);
  if (filters.page > 1) query.set("pagina", String(filters.page));
  return `/loja/desempenho${query.size ? `?${query}` : ""}`;
}
