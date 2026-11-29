import { saoPauloDay } from "./units-summary.mjs";

/** Kinds returned by public.store_network_pending, in the order the database ranks them. */
export const NETWORK_PENDING_KINDS = {
  installments_overdue: { label: "Parcelas atrasadas", action: "Abrir venda", destination: "solicitacao" },
  documents_requested: { label: "Análise pediu informações", action: "Ver pendência", destination: "solicitacao" },
  approval_expiring: { label: "Aprovação perto de vencer", action: "Concluir venda", destination: "solicitacao" },
  entry_pending: { label: "Entrada não paga", action: "Abrir venda", destination: "solicitacao" },
  contract_pending: { label: "Contrato sem aceite", action: "Abrir venda", destination: "solicitacao" },
  installments_due_today: { label: "Parcelas vencendo hoje", action: "Abrir venda", destination: "solicitacao" },
  delivery_pending: { label: "Entrega não registrada", action: "Registrar entrega", destination: "solicitacao" },
  support_answered: { label: "Resposta da CredMaisPay no suporte", action: "Ler resposta", destination: "suporte" },
  form_waiting: { label: "Fichas sem atendimento", action: "Atender ficha", destination: "ficha" },
};

export const networkPendingKind = (kind) => Object.hasOwn(NETWORK_PENDING_KINDS, kind) ? NETWORK_PENDING_KINDS[kind] : null;

/** Short line under each item; dates are Brasília calendar days. */
export function networkPendingDetail(item, today) {
  const day = typeof item.since === "string" && !Number.isNaN(Date.parse(item.since)) ? saoPauloDay(new Date(item.since)) : null;
  const days = day ? Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${day}T00:00:00Z`)) / 86_400_000) : null;
  if (item.kind === "installments_overdue") return `${item.extra} parcela(s) · a mais antiga venceu há ${days} dia(s)`;
  if (item.kind === "installments_due_today") return `${item.extra} parcela(s) vencem hoje`;
  if (item.kind === "approval_expiring") return item.extra === 0 ? "A aprovação vence hoje" : `A aprovação vence em ${item.extra} dia(s)`;
  if (days === null) return "";
  return days <= 0 ? "Desde hoje" : `Há ${days} dia(s)`;
}
