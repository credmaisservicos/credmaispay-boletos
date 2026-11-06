export const SETTINGS_GROUPS = ["Crédito", "Financeiro", "Operação", "Sistema"] as const;

export const SETTINGS_SECTIONS = [
  { slug: "taxas", legacy: "taxas", label: "Taxas do crediário", group: "Crédito", description: "Taxas por frequência e simulação dos valores das parcelas." },
  { slug: "parcelamento", legacy: "parcelamento", label: "Limites de parcelamento", group: "Crédito", description: "Máximo de parcelas padrão e exceções por segmento de loja." },
  { slug: "validade", legacy: "validade", label: "Validade da aprovação", group: "Crédito", description: "Prazo para a loja concluir uma venda aprovada." },
  { slug: "aprovacao-automatica", legacy: "automatica", label: "Aprovação automática", group: "Crédito", description: "Ativação e critérios para aprovação dos casos fáceis." },
  { slug: "consultas", legacy: "bureau", label: "Consultas de crédito", group: "Crédito", description: "Consultas disponíveis, preços e pacotes de análise." },
  { slug: "tarifas", legacy: "tarifas", label: "Comissão e mensalidade", group: "Financeiro", description: "Comissão das vendas, setup, mensalidade e período grátis das lojas." },
  { slug: "cobranca", legacy: "cobranca", label: "Régua de cobrança", group: "Financeiro", description: "Multa, juros e calendário de lembretes de pagamento." },
  { slug: "descontos", legacy: "desconto", label: "Descontos em acordos", group: "Financeiro", description: "Limite de desconto sobre multa e juros para a equipe." },
  { slug: "ofertas", legacy: "ofertas", label: "Ofertas de acordo", group: "Financeiro", description: "Opções de negociação apresentadas no app do cliente." },
  { slug: "repasses", legacy: "repasse", label: "Repasse agrupado", group: "Financeiro", description: "Agrupamento diário e valor mínimo de transferência para lojas." },
  { slug: "gestao", legacy: "gestao", label: "Gestão e acessos", group: "Operação", description: "Fila, metas, mensagens, equipe, segurança da conta e manutenção." },
  { slug: "contato", legacy: "carne", label: "Contato no carnê", group: "Operação", description: "Razão social, CNPJ e canais de atendimento da CredMaisPay." },
  { slug: "avisos", legacy: "aviso", label: "Avisos nos painéis", group: "Operação", description: "Comunicados para lojas e operadores, com prazo de exibição." },
  { slug: "atendimento", legacy: "horario", label: "Atendimento e segurança", group: "Operação", description: "Dias e horários de análise e exigência de verificação em duas etapas." },
  { slug: "indicacoes", legacy: "indicacao", label: "Indique e ganhe", group: "Operação", description: "Ativação do programa de indicações e descrição do benefício." },
  { slug: "integracoes", legacy: "integracoes", label: "Central de integrações", group: "Sistema", description: "Configuração do banco, consultas de crédito, e-mail, WhatsApp e IA." },
  { slug: "documentos", legacy: "documentos", label: "Documentos e privacidade", group: "Sistema", description: "Retenção, descarte, proteção dos documentos e políticas pendentes." },
  { slug: "contrato", legacy: "contrato", label: "Contrato do cliente", group: "Sistema", description: "Texto e versão do contrato usado nas novas vendas." },
  { slug: "feriados", legacy: "feriados", label: "Feriados", group: "Sistema", description: "Datas usadas nos avisos de vencimento para as lojas." },
  { slug: "historico", legacy: "historico", label: "Histórico de mudanças", group: "Sistema", description: "Alterações recentes, responsáveis e valores anteriores." },
] as const;

export type SettingsSection = (typeof SETTINGS_SECTIONS)[number]["slug"];
export const settingsHref = (slug: SettingsSection) => `/operador/configuracoes/${slug}`;

export function legacySettingsSection(key: string) {
  if (key === "taxa" || key === "salvo") return SETTINGS_SECTIONS[0];
  if (key === "contato") return SETTINGS_SECTIONS.find((section) => section.slug === "contato");
  return SETTINGS_SECTIONS.find((section) => section.legacy === key);
}
