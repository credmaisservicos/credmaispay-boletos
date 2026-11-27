import { STORE_ACTION_CAPABILITIES } from "@/lib/store/permissions";

export const BRANCH_TEAM_CAPABILITY_KEYS = [
  "propostas_atribuir", "produtos_ler", "estoque_ler", "agenda_ler", "agenda_editar", "pos_venda_ler", "suporte_ler", "suporte_editar",
] as const;

export const BRANCH_TEAM_CAPABILITIES = STORE_ACTION_CAPABILITIES.filter(({ key }) =>
  BRANCH_TEAM_CAPABILITY_KEYS.some((allowed) => allowed === key));
