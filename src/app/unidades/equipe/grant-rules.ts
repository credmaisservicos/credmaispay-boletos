import type { StaffPermissions } from "@/lib/store/permissions";

export const proposalGrantHint = "Para criar solicitações, habilite também “Ver fichas, solicitações e vendas” e “Ver clientes” na mesma unidade.";

export function validProposalGrant(permissions: StaffPermissions) {
  return permissions.propostas_criar !== true
    || (permissions.propostas_ler === true && permissions.clientes_ler === true);
}
