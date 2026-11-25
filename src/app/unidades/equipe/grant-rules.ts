import type { StaffPermissions } from "@/lib/store/permissions";

export const proposalGrantHint = "Para criar solicitações, habilite também “Ver fichas, solicitações e vendas” e “Ver clientes” na mesma unidade.";

export function validProposalGrant(permissions: StaffPermissions) {
  return permissions.propostas_criar !== true
    || (permissions.propostas_ler === true && permissions.clientes_ler === true);
}

export function describeGrantChanges(
  actions: readonly { key: keyof StaffPermissions; label: string }[],
  before: StaffPermissions,
  after: StaffPermissions,
) {
  return {
    allowed: actions.filter(({ key }) => after[key]).map(({ label }) => label),
    granted: actions.filter(({ key }) => after[key] && !before[key]).map(({ label }) => label),
    revoked: actions.filter(({ key }) => before[key] && !after[key]).map(({ label }) => label),
  };
}
