import { queryText } from "@/lib/ui/search-params.mjs";
import { storeListPage } from "@/lib/store/list-filters";

export const SUPPORT_CATEGORIES = {
  solicitacao: "Solicitação", documentos: "Documentos", vendas: "Vendas", contrato: "Contrato",
  repasse: "Repasse", antecipacao: "Antecipação", mensalidade: "Mensalidade",
  cobranca: "Cobrança", acesso: "Acesso", cadastro: "Cadastro", sistema: "Sistema", outro: "Outro",
} as const;
export const SUPPORT_PRIORITIES = { normal: "Normal", alta: "Alta", critica: "Crítica" } as const;

export function supportPriority(value: string | null | undefined) {
  return value && Object.hasOwn(SUPPORT_PRIORITIES, value) ? value as keyof typeof SUPPORT_PRIORITIES : undefined;
}

export type SupportCategory = keyof typeof SUPPORT_CATEGORIES;
export type SupportFormState = { message?: string; values?: Record<string, string> };
export const SUPPORT_FILTERS = ["responder", "aguardando", "encerrados", "abertos", "todos", "pausados"] as const;

export function supportCategory(value: string | null | undefined) {
  return value && Object.hasOwn(SUPPORT_CATEGORIES, value) ? value as SupportCategory : undefined;
}

export function supportId(value: string | null | undefined) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value ?? "") ? value! : undefined;
}

export function supportProtocol(id: string) {
  return "CH-" + id.slice(-8).toUpperCase();
}

export function supportFormValues(data: FormData) {
  return Object.fromEntries(["subject", "body", "application_id", "payout_id", "expected_value", "fee_id", "store_id", "category", "solicitar_resposta", "ticket_id", "return_query", "mensagens"].map(key => [key, String(data.get(key) ?? "").slice(0, 4000)]));
}

/** A list context, never a path or another panel's destination. */
export function supportListQuery(raw: string, operator: boolean) {
  const input = new URLSearchParams(raw.slice(0, 4000)), output = new URLSearchParams();
  const filter = SUPPORT_FILTERS.find(key => key === input.get("filtro") && (operator || key !== "pausados"));
  output.set("filtro", filter ?? (operator ? "responder" : "abertos"));
  const term = queryText(input.get("q"));
  if (term) output.set("q", term);
  for (const key of operator ? ["loja", "solicitacao"] : ["solicitacao"]) {
    const value = supportId(input.get(key));
    if (value) output.set(key, value);
  }
  if (operator) {
    const category = supportCategory(input.get("categoria"));
    if (category) output.set("categoria", category);
    const owner = input.get("responsavel");
    if (owner === "comigo" || owner === "sem-responsavel" || supportId(owner)) output.set("responsavel", owner!);
    const priority = supportPriority(input.get("prioridade"));
    if (priority) output.set("prioridade", priority);
  }
  const page = storeListPage(input.get("pagina") ?? undefined);
  if (page > 1) output.set("pagina", String(page));
  return output.toString();
}
