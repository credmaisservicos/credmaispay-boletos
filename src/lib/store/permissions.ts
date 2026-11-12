/**
 * Staff profiles are the starting point (gerente sells and sees finance; vendedor only sells; caixa only
 * finance) and the store admin can turn single permissions on or off per staff member. The store admin can
 * do everything. The four newer capabilities are always checked together with the base check of each action
 * (see STORE_CAPABILITIES), so they default to on for every profile and only take actions away.
 */
export type StoreCapability = "vender" | "financeiro" | "vendas_sensiveis" | "consultas" | "clientes" | "produtos";
export type StaffProfile = "gerente" | "vendedor" | "caixa";
export type StaffPermissions = Partial<Record<StoreCapability, boolean>>;
export const STAFF_PROFILES: Record<StaffProfile, string> = { gerente: "Gerente (vende e vê o financeiro)", vendedor: "Vendedor (só vendas)", caixa: "Caixa (só financeiro)" };

/** Labels and help for the team page, in display order. */
export const STORE_CAPABILITIES: { key: StoreCapability; label: string; hint: string }[] = [
  { key: "vender", label: "Vender", hint: "Nova solicitação, acompanhamento das vendas, agenda e orçamentos." },
  { key: "financeiro", label: "Financeiro", hint: "Recebimentos, movimento do dia, relatórios e mensalidade." },
  { key: "vendas_sensiveis", label: "Ações sensíveis de venda", hint: "Cancelar solicitação, concluir venda e cobrar a entrada (também exigem Vender) e pedir cancelamento de venda." },
  { key: "consultas", label: "Consultas de crédito", hint: "Fazer consulta paga (também exige Vender) e recarregar o saldo (também exige Financeiro)." },
  { key: "clientes", label: "Clientes", hint: "Editar, arquivar e importar clientes. Também exige Vender; exportar CSV exige ainda Financeiro." },
  { key: "produtos", label: "Estoque e etiquetas", hint: "Movimentar estoque (também exige Vender) e gerar etiquetas. Cadastrar produtos é só do responsável." },
];

const PROFILE_DEFAULTS: Record<StaffProfile, readonly StoreCapability[]> = {
  gerente: ["vender", "financeiro", "vendas_sensiveis", "consultas", "clientes", "produtos"],
  vendedor: ["vender", "vendas_sensiveis", "consultas", "clientes", "produtos"],
  caixa: ["financeiro", "vendas_sensiveis", "consultas", "clientes", "produtos"],
};

export function profileDefault(profile: string | null | undefined, capability: StoreCapability) {
  return (PROFILE_DEFAULTS[(profile ?? "gerente") as StaffProfile] ?? []).includes(capability);
}

type MembershipLike = { role: string; staff_profile?: string | null; staff_permissions?: StaffPermissions | Record<string, unknown> | null };

/** Same rule as private.store_can() in the database: the adjustment if set, otherwise the profile default. */
export function storeCan(membership: MembershipLike, capability: StoreCapability) {
  if (membership.role === "store_admin") return true;
  if (membership.role !== "store_staff") return false;
  const override = membership.staff_permissions?.[capability];
  return typeof override === "boolean" ? override : profileDefault(membership.staff_profile, capability);
}

/** Adjustments to save: only the values that differ from the profile default ({} = profile default). */
export function permissionOverrides(profile: string | null | undefined, chosen: Partial<Record<StoreCapability, boolean>>): StaffPermissions {
  const result: StaffPermissions = {};
  for (const { key } of STORE_CAPABILITIES) {
    const value = chosen[key] === true;
    if (value !== profileDefault(profile, key)) result[key] = value;
  }
  return result;
}
