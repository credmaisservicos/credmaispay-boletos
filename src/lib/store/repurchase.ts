import { storeQueryText } from "./list-filters";

export type RepurchaseCandidate = { customer_id: string; full_name: string; phone: string; purchases: number; paid: number; total: number; open_cents: number; last_sale_at: string; contacted_at?: string | null; whatsapp_invite_available?: boolean };
const normalize = (value: string) => value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("pt-BR");

export function repurchaseFilters(params: Record<string, unknown>) {
  return {
    q: storeQueryText(params.q),
    status: params.filtro === "quitados" || params.filtro === "pagando" ? params.filtro : "",
    order: params.ordem === "nome" || params.ordem === "recentes" ? params.ordem : "pagos",
    contact: params.contato === "pendente" || params.contato === "registrado" ? params.contato : "",
  };
}

export function repurchaseRows(rows: RepurchaseCandidate[], { q, status, order, contact }: ReturnType<typeof repurchaseFilters>) {
  const digits = q.replace(/\D/g, ""), name = normalize(q);
  return rows.filter(row => (!q || normalize(row.full_name).includes(name) || (digits.length >= 4 && (row.phone ?? "").replace(/\D/g, "").includes(digits)))
    && (!status || (status === "quitados" ? Number(row.paid) >= Number(row.total) : Number(row.paid) < Number(row.total)))
    && (!contact || (contact === "registrado" ? Boolean(row.contacted_at) : !row.contacted_at)))
    .sort((a, b) => (order === "nome" ? a.full_name.localeCompare(b.full_name, "pt-BR") : order === "recentes" ? b.last_sale_at.localeCompare(a.last_sale_at)
      : b.paid / Math.max(1, b.total) - a.paid / Math.max(1, a.total)) || a.customer_id.localeCompare(b.customer_id));
}

export function repurchaseQuery({ q, status, order, contact }: ReturnType<typeof repurchaseFilters>) {
  return new URLSearchParams({ q, filtro: status, ordem: order, contato: contact });
}
