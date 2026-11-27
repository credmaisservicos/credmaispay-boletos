export const SETTINGS_GROUPS = [
  { label: "Regras do crediário", description: "Taxas, parcelas, aprovação e consultas." },
  { label: "Cobrança e acordos", description: "Multas, lembretes, descontos e renegociação." },
  { label: "Comissão e repasses", description: "Comissão, mensalidade e transferências às lojas." },
  { label: "Loja e atendimento", description: "Dados do carnê, avisos, contrato e calendário." },
  { label: "Acessos e sistema", description: "Equipe, integrações, privacidade e segurança." },
] as const;

export const SETTINGS_SECTIONS = [
  { slug: "taxas", legacy: "taxas", label: "Taxas do crediário", group: "Regras do crediário", description: "Taxas e simulação das parcelas.", keys: ["default_addon_rate_bps","default_weekly_rate_bps","default_fortnightly_rate_bps"], keywords: "juros acrescimo simulacao parcela semanal quinzenal mensal" },
  { slug: "parcelamento", legacy: "parcelamento", label: "Limites de parcelamento", group: "Regras do crediário", description: "Número máximo de parcelas por venda.", keys: ["max_installments","max_installments_by_segment"], keywords: "parcelas limite segmento maximo" },
  { slug: "validade", legacy: "validade", label: "Validade da aprovação", group: "Regras do crediário", description: "Prazo para concluir uma venda aprovada.", keys: ["approval_valid_days"], keywords: "prazo expira aprovacao dias" },
  { slug: "aprovacao-automatica", legacy: "automatica", label: "Aprovação automática por regras", group: "Regras do crediário", description: "Limites de casos fáceis; o parecer da IA é consultivo.", keys: ["auto_approve_enabled","auto_approve_max_cents","auto_approve_min_paid"], keywords: "casos faceis automatica regras fixas ia homologacao" },
  { slug: "consultas", legacy: "bureau", label: "Consultas de crédito", group: "Regras do crediário", description: "Consultas disponíveis e preços.", keys: ["bureau_markup_bps","bureau_store_enabled","bureau_reuse_days","bureau_default_items","bureau_quick_items","bureau_full_items"], keywords: "bureau serasa spc score preco pacote" },
  { slug: "tarifas", legacy: "tarifas", label: "Comissão e mensalidade", group: "Comissão e repasses", description: "Valores cobrados das lojas e comissão das vendas.", keys: ["commission_rate_bps","monthly_fee_cents","setup_fee_cents","trial_days","setup_block_days"], keywords: "comissao mensalidade setup gratis periodo bloqueio" },
  { slug: "comissoes-rua", legacy: "comissoes-rua", label: "Comissões da equipe de rua", group: "Comissão e repasses", description: "Liberação, prazo e revisão de comissões em vendas canceladas.", keys: [], keywords: "vendedor coordenador pagamentos equipe rua cancelar devolucao" },
  { slug: "cobranca", legacy: "cobranca", label: "Cobranças e lembretes", group: "Cobrança e acordos", description: "Multa, juros e datas dos lembretes.", keys: ["late_fee_bps","late_interest_monthly_bps","reminder_days_before","overdue_reminder_days"], keywords: "multa juros atraso lembrete regua" },
  { slug: "descontos", legacy: "desconto", label: "Descontos em acordos", group: "Cobrança e acordos", description: "Limites de desconto para renegociações.", keys: ["agreement_max_discount_bps"], keywords: "desconto acordo multa juros equipe" },
  { slug: "ofertas", legacy: "ofertas", label: "Opções de renegociação", group: "Cobrança e acordos", description: "Parcelas e descontos oferecidos ao cliente.", keys: ["agreement_offers_enabled","agreement_offer_max_installments","agreement_offer_min_part_cents","agreement_offer_max_overdue_days","agreement_offer_discount_bps"], keywords: "acordo renegociacao app cliente" },
  { slug: "repasses", legacy: "repasse", label: "Repasses às lojas", group: "Comissão e repasses", description: "Frequência e valor mínimo de transferência.", keys: ["payout_daily_batch","payout_batch_min_cents"], keywords: "repasse transferencia pix antecipacao minimo agrupado" },
  { slug: "gestao", legacy: "gestao", label: "Operação e acessos", group: "Acessos e sistema", description: "Fila, metas, mensagens, equipe e manutenção.", keys: [], keywords: "fila meta equipe acessos backup" },
  { slug: "contato", legacy: "carne", label: "Dados no carnê", group: "Loja e atendimento", description: "Razão social e canais de atendimento exibidos ao cliente.", keys: ["beneficiary_legal_name","beneficiary_cnpj","beneficiary_address","support_phone","support_email"], keywords: "carne cnpj razao social telefone email endereco" },
  { slug: "avisos", legacy: "aviso", label: "Avisos para as lojas", group: "Loja e atendimento", description: "Comunicados exibidos nos painéis.", keys: ["notice_text","notice_until"], keywords: "comunicado manutencao faixa banner" },
  { slug: "atendimento", legacy: "horario", label: "Horário e segurança", group: "Acessos e sistema", description: "Horários de atendimento e verificação em duas etapas.", keys: ["hours_start","hours_end","hours_days","require_operator_mfa"], keywords: "horario dias 2fa seguranca verificacao" },
  { slug: "indicacoes", legacy: "indicacao", label: "Indicações", group: "Loja e atendimento", description: "Programa de indicação e benefício oferecido.", keys: ["referral_enabled","referral_benefit_text"], keywords: "indique ganhe beneficio" },
  { slug: "integracoes", legacy: "integracoes", label: "Integrações", group: "Acessos e sistema", description: "Conexões com banco, consultas, e-mail, WhatsApp e IA.", keys: [], keywords: "asaas banco whatsapp email ia chaves" },
  { slug: "documentos", legacy: "documentos", label: "Privacidade e documentos", group: "Acessos e sistema", description: "Retenção e descarte dos documentos enviados.", keys: [], keywords: "retencao lgpd privacidade descarte" },
  { slug: "funcoes-em-teste", legacy: "funcoes-em-teste", label: "Funções em teste", group: "Acessos e sistema", description: "Controle quais unidades podem usar funções novas e consulte as alterações.", keys: [], keywords: "piloto ativar liberar disponibilidade unidades" },
  { slug: "uso-do-produto", legacy: "uso-do-produto", label: "Uso do produto", group: "Acessos e sistema", description: "Acompanhe as etapas de uso, o tempo da análise e o alcance do piloto.", keys: [], keywords: "metricas evento funil adesao estatisticas" },
  { slug: "contrato", legacy: "contrato", label: "Contrato do cliente", group: "Loja e atendimento", description: "Texto do contrato usado nas novas vendas.", keys: [], keywords: "modelo texto versao clausulas" },
  { slug: "contratos-loja", legacy: "contratos-loja", label: "Contratos da loja", group: "Loja e atendimento", description: "Revise contratos de credenciamento e acompanhe a publicação.", keys: [], keywords: "credenciamento termo aceite matriz filial vigencia" },
  { slug: "feriados", legacy: "feriados", label: "Feriados", group: "Loja e atendimento", description: "Datas que alteram os avisos de vencimento.", keys: [], keywords: "datas calendario vencimento" },
  { slug: "historico", legacy: "historico", label: "Histórico de alterações", group: "Acessos e sistema", description: "Consulte e desfaça mudanças nas configurações.", keys: [], keywords: "auditoria mudancas desfazer quem alterou" },
] as const satisfies readonly { slug: string; legacy: string; label: string; group: (typeof SETTINGS_GROUPS)[number]["label"]; description: string; keys: readonly string[]; keywords: string }[];

const normalizeSettingsSearch = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export function findSettings(query: string) {
  const normalizedQuery = normalizeSettingsSearch(query.trim());
  return SETTINGS_SECTIONS.filter((section) => !normalizedQuery || normalizeSettingsSearch(`${section.label} ${section.description} ${section.group} ${section.keywords}`).includes(normalizedQuery));
}

export type SettingsSection = (typeof SETTINGS_SECTIONS)[number]["slug"];
export const settingsHref = (slug: SettingsSection) => `/operador/configuracoes/${slug}`;

export function legacySettingsSection(key: string) {
  if (key === "taxa" || key === "salvo") return SETTINGS_SECTIONS[0];
  if (key === "contato") return SETTINGS_SECTIONS.find((section) => section.slug === "contato");
  return SETTINGS_SECTIONS.find((section) => section.legacy === key);
}
