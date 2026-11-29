import type { SupabaseClient } from "@supabase/supabase-js";
import { STORE_DIRECTORY_ORDER } from "@/lib/operator/store-directory.mjs";
import { parseUnitId } from "@/lib/store/active-unit.mjs";
import { storeFilterDay } from "@/lib/store/list-filters";
import { formatDay } from "@/lib/ui/labels";

export const BILLING_FILTER_LABELS = {
  cobrar: "A cobrar", "sem-boleto": "Sem boleto", abertas: "Em aberto", vencidas: "Vencidas",
  semana: "Próximos 7 dias", futuras: "Futuras", pagas: "Pagas", todas: "Todas",
};
export const OVERDUE_FILTER_LABELS = { todas: "Todas", "ate-7": "1 a 7 dias", "8-30": "8 a 30 dias", "mais-30": "Mais de 30 dias" };
export const STORE_FILTER_LABELS = {
  todas: "Todas", atencao: "Precisam de atenção", bloqueadas: "Bloqueadas", semconta: "Sem conta de recebimento",
  incompleto: "Cadastro incompleto", vencido: "Com atraso", semvendas: "Sem vendas", inativas: "Suspensas",
};

export type OperatorListFilterScope = "cobrancas" | "vencidas" | "lojas";
const routes: Record<OperatorListFilterScope, { keys: string[]; options: Record<string, Record<string, string>>; hash: string }> = {
  cobrancas: { keys: ["filtro", "loja", "dia"], options: { filtro: BILLING_FILTER_LABELS }, hash: "#parcelas" },
  vencidas: { keys: ["faixa", "loja"], options: { faixa: OVERDUE_FILTER_LABELS }, hash: "#lista-vencidas" },
  lojas: { keys: ["filtro", "ordem"], options: { filtro: STORE_FILTER_LABELS, ordem: STORE_DIRECTORY_ORDER }, hash: "" },
};
const defaults: Record<OperatorListFilterScope, Record<string, string>> = {
  cobrancas: { filtro: "abertas" }, vencidas: { faixa: "todas" }, lojas: { filtro: "todas", ordem: "nome" },
};

export function isOperatorListFilterScope(value: string): value is OperatorListFilterScope {
  return Object.hasOwn(routes, value);
}

export function normalizeOperatorListFilter(scope: OperatorListFilterScope, raw: string): string | null {
  if (raw.length > 300) return null;
  const { keys, options } = routes[scope];
  const values = new Map<string, string>();
  for (const [key, value] of new URLSearchParams(raw)) {
    if (!keys.includes(key) || values.has(key)) return null;
    if (key === "loja") {
      const id = parseUnitId(value);
      if (!id) return null;
      values.set(key, id);
    } else if (key === "dia") {
      const day = storeFilterDay(value);
      if (!day) return null;
      values.set(key, day);
    } else {
      if (!Object.hasOwn(options[key], value)) return null;
      values.set(key, value);
    }
  }
  const result = new URLSearchParams();
  for (const key of keys) {
    const value = values.get(key);
    if (value && value !== defaults[scope][key]) result.set(key, value);
  }
  return result.toString();
}

export function operatorListFilterTitle(scope: OperatorListFilterScope, query: string, storeNames?: ReadonlyMap<string, string>) {
  const fields = routes[scope].options;
  return [...new URLSearchParams(query)].map(([key, value]) => {
    if (key === "loja") return storeNames?.get(value) ?? "Loja selecionada";
    if (key === "dia") return formatDay(value);
    return fields[key][value];
  }).join(" · ");
}

export function operatorListFilterHref(scope: OperatorListFilterScope, query: string, feedback?: "salvo" | "removido" | "erro") {
  const search = new URLSearchParams(query);
  if (feedback) search.set("filtro_salvo", feedback);
  return "/operador/" + scope + (search.size ? "?" + search : "") + routes[scope].hash;
}

export function loadOperatorListFilters(client: SupabaseClient, scope: OperatorListFilterScope, userId: string) {
  return client.from("operator_saved_filters").select("id, query")
    .eq("user_id", userId).eq("page", scope).order("created_at").limit(10);
}
