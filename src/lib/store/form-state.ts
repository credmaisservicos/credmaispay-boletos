import { commercialHiddenParams } from "@/lib/commercial-reporting";

export type StoreFormState = { message?: string; values?: Record<string, string> };

export function storeFormValues(data: FormData, keys: string[]) {
  return Object.fromEntries(keys.map(key => [key, String(data.get(key) ?? "").slice(0, 2000)]));
}

/** Only list context is returned; identity and editable record IDs are never restored from a URL. */
export function storeFormReturnHref(path: "/loja/orcamentos" | "/loja/pos-venda" | "/loja/mural", data: FormData, saleId?: string) {
  const input = Object.fromEntries(new URLSearchParams(String(data.get("return_query") ?? "").slice(0, 4000)));
  const query = path === "/loja/mural"
    ? new URLSearchParams(Object.entries(input).filter(([key]) => ["q", "filtro", "pagina"].includes(key)))
    : new URLSearchParams(commercialHiddenParams(input, ["editar", "interesse", "venda"]));
  if (saleId) query.set("venda", saleId);
  query.set("salvo", "1");
  return `${path}?${query}`;
}
