import { queryText } from "@/lib/ui/search-params.mjs";
import { storeListPage } from "@/lib/store/list-filters";

export type SupportFormState = { message?: string; values?: Record<string, string> };
export function supportFormValues(data: FormData) {
  return Object.fromEntries(["subject", "body", "application_id", "store_id", "ticket_id", "return_query", "mensagens"].map(key => [key, String(data.get(key) ?? "").slice(0, 4000)]));
}

/** A list context, never a path or another panel's destination. */
export function supportListQuery(raw: string, operator: boolean) {
  const input = new URLSearchParams(raw.slice(0, 4000)), output = new URLSearchParams();
  const filter = input.get("filtro") ?? "";
  output.set("filtro", ["abertos", "encerrados", "todos"].includes(filter) ? filter : "abertos");
  const term = queryText(input.get("q"));
  if (term) output.set("q", term);
  for (const key of operator ? ["loja", "solicitacao"] : ["solicitacao"]) {
    const value = input.get(key) ?? "";
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) output.set(key, value);
  }
  const page = storeListPage(input.get("pagina") ?? undefined);
  if (page > 1) output.set("pagina", String(page));
  return output.toString();
}
