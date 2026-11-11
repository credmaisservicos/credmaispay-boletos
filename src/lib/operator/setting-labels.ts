import { formatCents } from "@/lib/ui/labels";

/** Plain names for the platform settings recorded in "settings.changed" events. */
export const SETTING_LABELS: Record<string, string> = {
  default_addon_rate_bps: "Taxa mensal", default_weekly_rate_bps: "Taxa semanal", default_fortnightly_rate_bps: "Taxa quinzenal",
  commission_rate_bps: "Comissão", monthly_fee_cents: "Mensalidade", setup_fee_cents: "Setup", trial_days: "Dias grátis", setup_block_days: "Dias de setup em atraso para bloquear",
  beneficiary_legal_name: "Razão social no carnê", beneficiary_cnpj: "CNPJ no carnê", beneficiary_address: "Endereço no carnê",support_phone: "Telefone de atendimento", support_email: "E-mail de atendimento",
  late_fee_bps: "Multa por atraso", late_interest_monthly_bps: "Juros ao mês", reminder_days_before: "Lembrete antes do vencimento (dias)", overdue_reminder_days: "Lembretes após o vencimento (dias)",
  max_installments: "Limite padrão de parcelas", max_installments_by_segment: "Limites por segmento",
  approval_valid_days: "Validade da aprovação (dias)", auto_approve_enabled: "Aprovação automática", auto_approve_max_cents: "Valor máximo da aprovação automática", auto_approve_min_paid: "Parcelas pagas exigidas",
  agreement_max_discount_bps: "Desconto máximo em acordos", notice_text: "Aviso nos painéis", notice_until: "Aviso até", hours_start: "Início do atendimento (hora)", hours_end: "Fim do atendimento (hora)",
  hours_days: "Dias de atendimento", require_operator_mfa: "Exigir 2FA dos operadores", operation_goal_cents: "Meta mensal de vendas",
  payout_daily_batch: "Repasse diário agrupado", payout_batch_min_cents: "Valor mínimo do repasse agrupado",
  agreement_offers_enabled: "Ofertas de acordo no app", agreement_offer_max_installments: "Ofertas: parcelas no máximo", agreement_offer_min_part_cents: "Ofertas: parcela mínima",
  agreement_offer_max_overdue_days: "Ofertas: atraso máximo (dias)", agreement_offer_discount_bps: "Ofertas: desconto na multa e nos juros",
  bureau_markup_bps: "Margem das consultas", bureau_store_enabled: "Consultas para lojas", bureau_reuse_days: "Reaproveitamento de consultas (dias)",
  bureau_default_items: "Itens padrão da análise", bureau_quick_items: "Pacote de análise rápida", bureau_full_items: "Pacote completo",
  referral_enabled: "Programa Indique e ganhe", referral_benefit_text: "Benefício da indicação",
};

/** Only trigger-generated before/after records belong in the settings history. */
export function settingsDifferences(details: unknown): [string, { de: unknown; para: unknown }][] {
  if (!details || typeof details !== "object" || Array.isArray(details)) return [];
  return Object.entries(details).filter((entry): entry is [string, { de: unknown; para: unknown }] => {
    const value: unknown = entry[1];
    return value !== null && typeof value === "object" && !Array.isArray(value) && Object.hasOwn(value, "de") && Object.hasOwn(value, "para");
  });
}

/** A changed setting shown the way the form shows it (percent, R$, sim/não), not the raw database value. */
export function settingValue(key: string, value: unknown) {
  if (value === null || value === undefined || value === "") return "vazio";
  if (typeof value === "boolean") return value ? "sim" : "não";
  if (key.endsWith("_bps") && typeof value === "number") return `${(value / 100).toFixed(2).replace(".", ",")}%`;
  if (key.endsWith("_cents") && typeof value === "number") return formatCents(value);
  if (Array.isArray(value)) return value.join(", ");
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}

/** "Comissão: 5,00% → 4,00% · Mensalidade: …" for a settings.changed event. */
export function describeSettingsChange(details: unknown) {
  return Object.entries((details ?? {}) as Record<string, { de?: unknown; para?: unknown }>)
    .map(([key, change]) => `${SETTING_LABELS[key] ?? key}: ${settingValue(key, change?.de)} → ${settingValue(key, change?.para)}`)
    .join(" · ");
}
