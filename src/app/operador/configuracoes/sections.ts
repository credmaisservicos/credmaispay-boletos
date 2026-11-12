export const SETTINGS_GROUPS = ["Crédito", "Dinheiro", "Cobrança", "Comunicação", "Loja e documentos", "Sistema"] as const;

export const SETTINGS_SECTIONS = [
  { slug: "taxas", legacy: "taxas", label: "Taxas do crediário", group: "Crédito", description: "Taxas por frequência e simulação dos valores das parcelas.", keys: ["default_addon_rate_bps","default_weekly_rate_bps","default_fortnightly_rate_bps"], keywords: "juros acrescimo simulacao parcela semanal quinzenal mensal" },
  { slug: "parcelamento", legacy: "parcelamento", label: "Limites de parcelamento", group: "Crédito", description: "Máximo de parcelas padrão e exceções por segmento de loja.", keys: ["max_installments","max_installments_by_segment"], keywords: "parcelas limite segmento maximo" },
  { slug: "validade", legacy: "validade", label: "Validade da aprovação", group: "Crédito", description: "Prazo para a loja concluir uma venda aprovada.", keys: ["approval_valid_days"], keywords: "prazo expira aprovacao dias" },
  { slug: "aprovacao-automatica", legacy: "automatica", label: "Aprovação automática", group: "Crédito", description: "Ativação e critérios para aprovação dos casos fáceis.", keys: ["auto_approve_enabled","auto_approve_max_cents","auto_approve_min_paid"], keywords: "ia casos faceis automatica" },
  { slug: "consultas", legacy: "bureau", label: "Consultas de crédito", group: "Crédito", description: "Consultas disponíveis, preços e pacotes de análise.", keys: ["bureau_markup_bps","bureau_store_enabled","bureau_reuse_days","bureau_default_items","bureau_quick_items","bureau_full_items"], keywords: "bureau serasa spc score preco pacote" },
  { slug: "tarifas", legacy: "tarifas", label: "Comissão e mensalidade", group: "Dinheiro", description: "Comissão das vendas, setup, mensalidade e período grátis das lojas.", keys: ["commission_rate_bps","monthly_fee_cents","setup_fee_cents","trial_days","setup_block_days"], keywords: "comissao mensalidade setup gratis periodo bloqueio" },
  { slug: "cobranca", legacy: "cobranca", label: "Régua de cobrança", group: "Cobrança", description: "Multa, juros e calendário de lembretes de pagamento.", keys: ["late_fee_bps","late_interest_monthly_bps","reminder_days_before","overdue_reminder_days"], keywords: "multa juros atraso lembrete regua" },
  { slug: "descontos", legacy: "desconto", label: "Descontos em acordos", group: "Cobrança", description: "Limite de desconto sobre multa e juros para a equipe.", keys: ["agreement_max_discount_bps"], keywords: "desconto acordo multa juros equipe" },
  { slug: "ofertas", legacy: "ofertas", label: "Ofertas de acordo", group: "Cobrança", description: "Opções de negociação apresentadas no app do cliente.", keys: ["agreement_offers_enabled","agreement_offer_max_installments","agreement_offer_min_part_cents","agreement_offer_max_overdue_days","agreement_offer_discount_bps"], keywords: "acordo renegociacao app cliente" },
  { slug: "repasses", legacy: "repasse", label: "Repasse agrupado", group: "Dinheiro", description: "Agrupamento diário e valor mínimo de transferência para lojas.", keys: ["payout_daily_batch","payout_batch_min_cents"], keywords: "repasse transferencia pix antecipacao minimo agrupado" },
  { slug: "gestao", legacy: "gestao", label: "Gestão e acessos", group: "Sistema", description: "Fila, metas, mensagens, equipe, segurança da conta e manutenção.", keys: [], keywords: "fila meta equipe acessos backup" },
  { slug: "contato", legacy: "carne", label: "Contato no carnê", group: "Comunicação", description: "Razão social, CNPJ e canais de atendimento da CredMaisPay.", keys: ["beneficiary_legal_name","beneficiary_cnpj","beneficiary_address","support_phone","support_email"], keywords: "carne cnpj razao social telefone email endereco" },
  { slug: "avisos", legacy: "aviso", label: "Avisos nos painéis", group: "Comunicação", description: "Comunicados para lojas e operadores, com prazo de exibição.", keys: ["notice_text","notice_until"], keywords: "comunicado manutencao faixa banner" },
  { slug: "atendimento", legacy: "horario", label: "Atendimento e segurança", group: "Sistema", description: "Dias e horários de análise e exigência de verificação em duas etapas.", keys: ["hours_start","hours_end","hours_days","require_operator_mfa"], keywords: "horario dias 2fa seguranca verificacao" },
  { slug: "indicacoes", legacy: "indicacao", label: "Indique e ganhe", group: "Comunicação", description: "Ativação do programa de indicações e descrição do benefício.", keys: ["referral_enabled","referral_benefit_text"], keywords: "indique ganhe beneficio" },
  { slug: "integracoes", legacy: "integracoes", label: "Central de integrações", group: "Sistema", description: "Configuração do banco, consultas de crédito, e-mail, WhatsApp e IA.", keys: [], keywords: "asaas banco whatsapp email ia chaves" },
  { slug: "documentos", legacy: "documentos", label: "Documentos e privacidade", group: "Loja e documentos", description: "Retenção, descarte, proteção dos documentos e políticas pendentes.", keys: [], keywords: "retencao lgpd privacidade descarte" },
  { slug: "contrato", legacy: "contrato", label: "Contrato do cliente", group: "Loja e documentos", description: "Texto e versão do contrato usado nas novas vendas.", keys: [], keywords: "modelo texto versao clausulas" },
  { slug: "feriados", legacy: "feriados", label: "Feriados", group: "Loja e documentos", description: "Datas usadas nos avisos de vencimento para as lojas.", keys: [], keywords: "datas calendario vencimento" },
  { slug: "historico", legacy: "historico", label: "Histórico de mudanças", group: "Sistema", description: "Alterações recentes, responsáveis e valores anteriores.", keys: [], keywords: "auditoria mudancas desfazer quem alterou" },
] as const satisfies readonly { slug: string; legacy: string; label: string; group: (typeof SETTINGS_GROUPS)[number]; description: string; keys: readonly string[]; keywords: string }[];

export type SettingsSection = (typeof SETTINGS_SECTIONS)[number]["slug"];
export const settingsHref = (slug: SettingsSection) => `/operador/configuracoes/${slug}`;

export function legacySettingsSection(key: string) {
  if (key === "taxa" || key === "salvo") return SETTINGS_SECTIONS[0];
  if (key === "contato") return SETTINGS_SECTIONS.find((section) => section.slug === "contato");
  return SETTINGS_SECTIONS.find((section) => section.legacy === key);
}
