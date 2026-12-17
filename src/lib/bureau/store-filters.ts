import { BUREAU_STATUS } from "@/lib/bureau/items";
import { storeFilterDay, storeListPage } from "@/lib/store/list-filters";
import { isFutureInstant } from "@/lib/ui/labels";
import { openDocument, sealDocument } from "@/lib/security/document-ref.mjs";

export const CREDIT_LEDGER_KINDS: Record<string, string> = { topup: "Recarga", consulta: "Consulta", estorno: "Estorno", ajuste: "Ajuste CredCompras" };

export function readBureauHistoryFilters(params: { filtro?: string; documento?: string; tipo?: string; de?: string; ate?: string; pagina?: string; extrato?: string; cpf?: string; busca?: string }) {
  const from = storeFilterDay(params.de), to = storeFilterDay(params.ate);
  // CPF/CNPJ search: digits only (so no LIKE wildcards), 3 to 14 of them; anything else is ignored.
  // Typed in the form (`cpf`, sent by POST) or the opaque reference in the URL (`busca`); never plain digits in a link.
  const digits = String(params.cpf || openDocument(params.busca) || "").replace(/\D/g, "");
  return {
    status: Object.hasOwn(BUREAU_STATUS, params.filtro ?? "") ? params.filtro! : "",
    document: ["cpf", "cnpj"].includes(params.documento ?? "") ? params.documento! : "",
    kind: Object.hasOwn(CREDIT_LEDGER_KINDS, params.tipo ?? "") ? params.tipo! : "",
    search: /^\d{3,14}$/.test(digits) ? digits : "",
    from, to, invalidRange: Boolean(from && to && from > to),
    page: storeListPage(params.pagina), ledgerPage: storeListPage(params.extrato),
  };
}

export function bureauHistoryHref(filters: ReturnType<typeof readBureauHistoryFilters>) {
  const query = new URLSearchParams();
  for (const [key, value] of [["filtro", filters.status], ["documento", filters.document], ["tipo", filters.kind], ["de", filters.from], ["ate", filters.to], ["busca", filters.search ? sealDocument(filters.search) ?? "" : ""]]) if (value) query.set(key, value);
  if (filters.page > 1) query.set("pagina", String(filters.page));
  if (filters.ledgerPage > 1) query.set("extrato", String(filters.ledgerPage));
  return `/loja/consultas/historico${query.size ? `?${query}` : ""}`;
}

export function bureauTopupState(row: { status: string; pix_copy_paste: string | null; charge_expires_at: string | null }) {
  if (row.status === "paid") return { label: "Paga", tone: "status-approved" };
  if (row.status !== "open") return { label: "Situação não reconhecida", tone: "status-review" };
  if (!row.pix_copy_paste) return { label: "Pix não gerado", tone: "status-review" };
  if (!row.charge_expires_at) return { label: "Validade não informada", tone: "status-review" };
  return isFutureInstant(row.charge_expires_at) ? { label: "Aguardando pagamento", tone: "status-pending" } : { label: "Pix expirado", tone: "status-review" };
}
