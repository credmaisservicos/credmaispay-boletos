import type { ApplicationRequestListArgs } from "@/lib/queries/applications";
import { storeFilterDay } from "./list-filters";
import { APPLICATION_STATUS_LABELS } from "../ui/labels";

export const STORE_APPLICATION_GROUPS: { key: string; label: string; statuses: string[] | null }[] = [
  { key: "todas", label: "Todas", statuses: null },
  { key: "documentos", label: "Aguardando documentos", statuses: ["needs_information"] },
  { key: "aprovadas", label: "Aprovadas para venda", statuses: ["approved"] },
  { key: "acao", label: "Precisa de ação", statuses: ["needs_information", "approved"] },
  { key: "andamento", label: "Em análise", statuses: ["submitted", "in_review"] },
  { key: "vendidas", label: "Vendidas", statuses: ["sale_completed"] },
  { key: "contrato", label: "Aguardando aceite do contrato", statuses: ["sale_completed"] },
  { key: "expiradas", label: "Aprovação expirada", statuses: ["expired"] },
  { key: "recusadas", label: "Recusadas", statuses: ["rejected"] },
  { key: "canceladas", label: "Canceladas", statuses: ["cancelled"] },
  { key: "rascunhos", label: "Rascunhos", statuses: ["draft"] },
  { key: "arquivadas", label: "Arquivadas", statuses: null },
  { key: "descartados", label: "Rascunhos descartados", statuses: ["draft"] },
];

const storeMoney = (value?: string) => value && /^\d{1,9}([.,]\d{1,2})?$/.test(value)
  ? Math.round(Number(value.replace(",", ".")) * 100) : null;

export function storeApplicationFilters(params: { filtro?: string; de?: string; ate?: string; min?: string; max?: string; ordem?: string; loja?: string }) {
  const group = STORE_APPLICATION_GROUPS.find(item => item.key === params.filtro)
    ?? (typeof params.filtro === "string" && Object.hasOwn(APPLICATION_STATUS_LABELS, params.filtro)
      ? { key: params.filtro, label: APPLICATION_STATUS_LABELS[params.filtro], statuses: [params.filtro] }
      : STORE_APPLICATION_GROUPS[0]);
  const order = params.ordem;
  const args = {
    p_statuses: group.statuses,
    p_management: group.key === "arquivadas" ? "archived" : group.key === "descartados" ? "discarded" : "active",
    p_pending_contract: group.key === "contrato",
    p_from: storeFilterDay(params.de) || null,
    p_to: storeFilterDay(params.ate) || null,
    p_min: storeMoney(params.min),
    p_max: storeMoney(params.max),
    p_waiting: params.loja === "1",
    p_order: order === "valor" || order === "antigas" || order === "cliente" ? order : "recentes",
  } satisfies ApplicationRequestListArgs;
  return { group, args };
}

export type StoreApplicationMember = { user_id: string; email: string };

export function storeApplicationAuthor(value: string | undefined, userId: string, members: StoreApplicationMember[]) {
  if (value === "eu") return userId;
  return members.find(member => member.user_id === value)?.user_id ?? null;
}
