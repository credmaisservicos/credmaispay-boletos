import { queryText } from "@/lib/ui/search-params.mjs";
import { storeListPage } from "@/lib/store/list-filters";
import { addDays } from "@/lib/ui/dates";
import type { Database } from "@/lib/supabase/database.types";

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

export function performanceRange(key: string, today: string) {
  const [year, month] = today.split("-").map(Number);
  if (key === "30") return [addDays(today, -29), today];
  if (key === "90") return [addDays(today, -89), today];
  if (key === "anterior") {
    const last = new Date(Date.UTC(year, month - 1, 0)).toISOString().slice(0, 10);
    return [`${last.slice(0, 7)}-01`, last];
  }
  return [`${today.slice(0, 7)}-01`, today];
}

export type PerformanceRow = { user_id: string; email: string; role: string; applications: number; approved: number; rejected: number; sales: number; sales_cents: number };
export type PerformancePerson = Database["public"]["Functions"]["store_reporting_team"]["Returns"][number];
export const performanceName = (name: string) => name.includes("@") ? name.split("@")[0] : name;

export function filterPerformanceRows(rows: PerformanceRow[], emails: ReadonlyMap<string, string>, filters: ReturnType<typeof readPerformanceFilters>) {
  const term = filters.term.toLocaleLowerCase("pt-BR");
  return rows.filter(row => !term || `${row.email} ${emails.get(row.user_id) ?? ""}`.toLocaleLowerCase("pt-BR").includes(term)).sort((a, b) => {
    const diff = filters.sort === "vendas" ? b.sales - a.sales : filters.sort === "enviadas" ? b.applications - a.applications : filters.sort === "nome" ? 0 : b.sales_cents - a.sales_cents || b.applications - a.applications;
    return diff || performanceName(a.email).localeCompare(performanceName(b.email), "pt-BR");
  });
}
