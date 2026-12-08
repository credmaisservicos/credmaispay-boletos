/**
 * Staff profiles are the starting point (gerente sells and sees finance; vendedor only sells; caixa only
 * finance) and the store admin can turn single permissions on or off per staff member. The store admin can
 * do everything. The four newer capabilities are always checked together with the base check of each action
 * (see STORE_CAPABILITIES), so they default to on for every profile and only take actions away.
 */
type LegacyCapability = "vender" | "financeiro" | "vendas_sensiveis" | "consultas" | "clientes" | "produtos";
export type StoreCapability = LegacyCapability | (typeof STORE_ACTION_CAPABILITIES)[number]["key"];
export type StaffProfile = "gerente" | "vendedor" | "caixa";
export type StaffPermissions = Partial<Record<StoreCapability, boolean>>;
export const STAFF_PROFILES: Record<StaffProfile, string> = { gerente: "Gerente (vende e vê o financeiro)", vendedor: "Vendedor (só vendas)", caixa: "Caixa (só financeiro)" };

/** The three profiles as shown in the team form, the least powerful first. */
export const STAFF_PROFILE_CARDS: { key: StaffProfile; label: string; hint: string }[] = [
  { key: "vendedor", label: "Vendedor", hint: "Atende e vende. Não vê o financeiro da loja." },
  { key: "caixa", label: "Caixa", hint: "Vê o financeiro da loja. Não abre solicitações." },
  { key: "gerente", label: "Gerente", hint: "Atende, vende e vê o financeiro da loja." },
];

/** Labels and help for the team page, in display order. */
export const STORE_CAPABILITIES: { key: LegacyCapability; label: string; hint: string }[] = [
  { key: "vender", label: "Atender e vender", hint: "Abrir solicitações, acompanhar vendas, agenda e orçamentos." },
  { key: "financeiro", label: "Ver o financeiro", hint: "Recebimentos, movimento do dia, relatórios e mensalidade." },
  { key: "vendas_sensiveis", label: "Concluir e cancelar vendas", hint: "Concluir a venda, cobrar a entrada, cancelar solicitação e pedir cancelamento de venda." },
  { key: "consultas", label: "Consultas de crédito pagas", hint: "Fazer consulta paga. Comprar saldo exige também “Ver o financeiro”." },
  { key: "clientes", label: "Alterar clientes", hint: "Editar, arquivar e importar clientes. Baixar a lista exige também “Ver o financeiro”." },
  { key: "produtos", label: "Estoque e etiquetas", hint: "Registrar entradas e saídas do estoque e gerar etiquetas de preço." },
];

/** What a person ends up able to do, in plain words, for the summary of the team page. */
export const STAFF_ABILITIES: { key: StoreCapability; also?: StoreCapability; label: string }[] = [
  { key: "propostas_criar", label: "Abrir solicitações" },
  { key: "vendas_concluir", label: "Concluir vendas" },
  // The request is made on the sale page, which needs access to the records.
  { key: "vendas_cancelar", also: "propostas_ler", label: "Pedir cancelamento de venda" },
  { key: "clientes_editar", label: "Alterar clientes" },
  { key: "clientes_exportar", label: "Baixar a lista de clientes" },
  { key: "estoque_movimentar", label: "Movimentar o estoque" },
  { key: "etiquetas_gerar", label: "Gerar etiquetas" },
  { key: "repasses_ler", label: "Ver recebimentos" },
  { key: "financeiro_ler", label: "Ver relatórios financeiros" },
  { key: "mensalidade_pagar", label: "Pagar a mensalidade" },
  { key: "consultas_fazer", label: "Fazer consulta paga" },
  { key: "consultas_recarregar", label: "Comprar saldo de consultas" },
];

export const STORE_ACTION_CAPABILITIES = [
  { key: "propostas_ler", label: "Ver fichas, solicitações e vendas", hint: "Abre as listas e os registros autorizados." },
  { key: "propostas_unidade", label: "Ver registros de toda a unidade", hint: "Desmarcado, mostra só os registros próprios ou atribuídos." },
  { key: "propostas_criar", label: "Criar solicitações", hint: "Inicia e envia novas propostas de crediário." },
  { key: "propostas_complementar", label: "Complementar solicitações", hint: "Altera dados e envia informações para a análise." },
  { key: "propostas_atribuir", label: "Atribuir fichas online", hint: "Exige visibilidade de toda a unidade." },
  { key: "propostas_aceite", label: "Enviar e registrar aceite", hint: "Disponibiliza links e registra a aceitação do contrato." },
  { key: "propostas_exportar", label: "Exportar solicitações", hint: "Baixa os registros do próprio escopo." },
  { key: "vendas_concluir", label: "Concluir vendas", hint: "Conclui vendas aprovadas e registra vendas pagas." },
  { key: "vendas_cancelar", label: "Solicitar cancelamento", hint: "Cancela solicitações e pede o cancelamento de vendas." },
  { key: "clientes_ler", label: "Ver clientes", hint: "Abre a carteira e os cadastros da unidade." },
  { key: "documentos_ler", label: "Abrir documentos privados", hint: "Exige também acesso ao registro associado." },
  { key: "clientes_editar", label: "Editar clientes", hint: "Cria, altera, arquiva e restaura cadastros." },
  { key: "clientes_importar", label: "Importar clientes", hint: "Registra cadastros em lote." },
  { key: "clientes_exportar", label: "Exportar clientes", hint: "Baixa dados pessoais dos clientes autorizados." },
  { key: "caixa_ler", label: "Ver caixa", hint: "Consulta os lançamentos e o movimento do dia." },
  { key: "caixa_lancar", label: "Lançar no caixa", hint: "Registra entradas e saídas da unidade." },
  { key: "repasses_ler", label: "Ver antecipações e repasses", hint: "Consulta previsões e transferências da unidade." },
  { key: "mensalidade_ler", label: "Ver mensalidade", hint: "Consulta cobranças da unidade." },
  { key: "mensalidade_pagar", label: "Pagar mensalidade", hint: "Gera cobrança para quitar a mensalidade." },
  { key: "financeiro_ler", label: "Ver relatórios financeiros", hint: "Consulta a saúde da carteira e as parcelas em atraso." },
  { key: "financeiro_exportar", label: "Exportar dados financeiros", hint: "Baixa relatórios financeiros que pode consultar." },
  { key: "produtos_ler", label: "Ver catálogo", hint: "Consulta produtos, preços e variações." },
  { key: "produtos_editar", label: "Editar catálogo", hint: "Cadastra, atualiza e arquiva produtos." },
  { key: "produtos_importar", label: "Importar produtos", hint: "Confere e aplica lotes no catálogo da unidade." },
  { key: "estoque_ler", label: "Ver estoque", hint: "Consulta saldos e movimentos." },
  { key: "estoque_movimentar", label: "Movimentar estoque", hint: "Registra entradas, saídas e estornos." },
  { key: "etiquetas_gerar", label: "Gerar etiquetas", hint: "Prepara etiquetas de preço a partir dos produtos." },
  { key: "agenda_ler", label: "Ver agenda e orçamentos", hint: "Consulta retornos, contatos e orçamentos." },
  { key: "agenda_editar", label: "Atualizar agenda e orçamentos", hint: "Registra contatos e atualiza atendimentos comerciais." },
  { key: "pos_venda_ler", label: "Ver pós-venda", hint: "Consulta entregas, trocas, devoluções e atendimentos." },
  { key: "pos_venda_editar", label: "Atualizar pós-venda", hint: "Registra e atualiza atendimentos após a venda." },
  { key: "suporte_ler", label: "Ver chamados", hint: "Acompanha as conversas com o suporte." },
  { key: "suporte_editar", label: "Abrir e atualizar chamados", hint: "Envia mensagens, anexos e atualiza chamados." },
  { key: "consultas_ler", label: "Ver histórico de crédito", hint: "Consulta o histórico e os resultados autorizados." },
  { key: "consultas_fazer", label: "Fazer consulta de crédito", hint: "Realiza consulta paga após confirmar a finalidade." },
  { key: "consultas_recarregar", label: "Recarregar saldo de consultas", hint: "Compra créditos para a unidade." },
] as const;

const PROFILE_DEFAULTS: Record<StaffProfile, readonly LegacyCapability[]> = {
  gerente: ["vender", "financeiro", "vendas_sensiveis", "consultas", "clientes", "produtos"],
  vendedor: ["vender", "vendas_sensiveis", "consultas", "clientes", "produtos"],
  caixa: ["financeiro", "vendas_sensiveis", "consultas", "clientes", "produtos"],
};

type MembershipLike = { role: string; staff_profile?: string | null; staff_permissions?: StaffPermissions | Record<string, unknown> | null; staff_sees_own_only?: boolean };

export function profileDefault(profile: string | null | undefined, capability: StoreCapability) {
  return storeCan({ role: "store_staff", staff_profile: profile }, capability);
}

/** Same rule as private.store_can() in the database: the adjustment if set, otherwise the profile default. */
export function storeCan(membership: MembershipLike, capability: StoreCapability) {
  if (membership.role === "store_admin") return true;
  if (membership.role !== "store_staff") return false;
  const override = membership.staff_permissions?.[capability];
  if (typeof override === "boolean") return override;

  const legacyDefault = (key: LegacyCapability) => {
    const value = membership.staff_permissions?.[key];
    return typeof value === "boolean" ? value : (PROFILE_DEFAULTS[(membership.staff_profile ?? "gerente") as StaffProfile] ?? []).includes(key);
  };

  switch (capability) {
    case "vender": case "financeiro": case "vendas_sensiveis": case "consultas": case "clientes": case "produtos":
      return legacyDefault(capability);
    case "propostas_ler": case "propostas_criar": case "propostas_complementar": case "propostas_aceite": case "propostas_exportar": case "documentos_ler":
    case "agenda_ler": case "agenda_editar": case "pos_venda_ler": case "pos_venda_editar":
      return legacyDefault("vender");
    case "caixa_lancar":
      return legacyDefault("vender");
    case "vendas_concluir":
      return legacyDefault("vender") && legacyDefault("vendas_sensiveis");
    case "vendas_cancelar":
      return legacyDefault("vendas_sensiveis");
    case "clientes_editar": case "clientes_importar":
      return legacyDefault("vender") && legacyDefault("clientes");
    case "clientes_exportar":
      return legacyDefault("vender") && legacyDefault("clientes") && legacyDefault("financeiro");
    case "caixa_ler": case "repasses_ler": case "mensalidade_ler": case "mensalidade_pagar": case "financeiro_ler": case "financeiro_exportar":
      return legacyDefault("financeiro");
    case "estoque_ler": case "estoque_movimentar":
      return legacyDefault("vender") && legacyDefault("produtos");
    case "etiquetas_gerar":
      return legacyDefault("produtos");
    case "consultas_ler":
      return legacyDefault("vender") || legacyDefault("financeiro");
    case "consultas_fazer":
      return legacyDefault("vender") && legacyDefault("consultas");
    case "consultas_recarregar":
      return legacyDefault("financeiro") && legacyDefault("consultas");
    case "propostas_atribuir": case "produtos_editar":
      return false;
    case "propostas_unidade":
      return !membership.staff_sees_own_only;
    case "clientes_ler": case "produtos_ler": case "suporte_ler": case "suporte_editar":
      return true;
    default:
      return false;
  }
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

export const staffAble = (member: MembershipLike, { key, also }: (typeof STAFF_ABILITIES)[number]) => storeCan(member, key) && (!also || storeCan(member, also));

/** True when the form repeats the access the person already has, so saving it must not rewrite anything. */
export function sameStaffAccess(member: MembershipLike, profile: string, chosen: Partial<Record<StoreCapability, boolean>>) {
  return (member.staff_profile ?? "gerente") === profile
    && STORE_CAPABILITIES.every(({ key }) => storeCan(member, key) === (chosen[key] === true));
}
