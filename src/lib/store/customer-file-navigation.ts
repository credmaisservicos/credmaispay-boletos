import { sealQuery } from "@/lib/security/document-ref.mjs";

const CUSTOMER_LIST = "/loja/clientes";
const RETURN_FILTERS = ["q", "ref", "filtro", "bairro", "valor", "etiqueta", "pagina"] as const;

export function customerFileNavigation(id: string, query: { origem?: unknown; pagina?: unknown; voltar?: unknown }) {
  const filters = new URLSearchParams();
  if (typeof query.voltar === "string" && query.voltar.length <= 1800) {
    const source = new URLSearchParams(query.voltar);
    for (const key of RETURN_FILTERS) {
      const value = source.get(key);
      if (value && value.length <= 150) filters.set(key, value);
    }
  }
  const returnQuery = sealQuery(CUSTOMER_LIST, filters) ?? filters.toString();
  const cameFromLate = query.origem === "atraso";
  const latePage = typeof query.pagina === "string" && /^\d{1,6}$/.test(query.pagina) ? Number(query.pagina) : 1;
  const returnHref = cameFromLate ? `/loja/cobrancas${latePage > 1 ? `?pagina=${latePage}` : ""}` : returnQuery ? `${CUSTOMER_LIST}?${returnQuery}` : CUSTOMER_LIST;
  const returnLabel = cameFromLate ? "Clientes em atraso" : "Clientes";
  function detailParams(tab: string) {
    const search = new URLSearchParams();
    if (tab !== "resumo") search.set("aba", tab);
    if (cameFromLate) {
      search.set("origem", "atraso");
      if (latePage > 1) search.set("pagina", String(latePage));
    } else if (returnQuery) search.set("voltar", returnQuery);
    return search;
  }
  function detailHref(tab: string, error?: "convite") {
    const search = detailParams(tab);
    if (error) search.set("erro", error);
    return `${CUSTOMER_LIST}/${id}${search.size ? `?${search}` : ""}`;
  }
  return { returnHref, returnLabel, detailHref, detailParams };
}
