import "server-only";
import { cache } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { SettingsSection } from "./sections";

const COLUMNS = "default_addon_rate_bps, max_installments, approval_valid_days, auto_approve_enabled, bureau_store_enabled, commission_rate_bps, monthly_fee_cents, late_fee_bps, late_interest_monthly_bps, reminder_days_before, overdue_reminder_days, agreement_max_discount_bps, agreement_offers_enabled, payout_daily_batch, payout_batch_min_cents, beneficiary_legal_name, notice_text, notice_until, hours_start, hours_end, referral_enabled, require_operator_mfa";

type Row = Record<string, unknown>;
const pct = (bps: unknown) => typeof bps === "number" ? `${(bps / 100).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%` : null;
const money = (cents: unknown) => cents == null ? null : (Number(cents) / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const onOff = (value: unknown) => typeof value === "boolean" ? (value ? "Ligado" : "Desligado") : null;

/** Short current value of each section, shown in the settings menu and overview (null when there is nothing to summarize). */
export function summarizeSettings(row: Row | null, now = new Date()): Partial<Record<SettingsSection, string>> {
  if (!row) return {};
  const before = Number(row.reminder_days_before ?? 0);
  const after = Array.isArray(row.overdue_reminder_days) ? row.overdue_reminder_days : [];
  const noticeActive = typeof row.notice_text === "string" && row.notice_text.trim() !== ""
    && (!row.notice_until || new Date(String(row.notice_until)) > now);
  const entries: [SettingsSection, string | null][] = [
    ["taxas", row.default_addon_rate_bps != null ? `${pct(row.default_addon_rate_bps)} mensal` : null],
    ["parcelamento", row.max_installments != null ? `até ${row.max_installments}x` : null],
    ["validade", row.approval_valid_days != null ? `${row.approval_valid_days} dias` : null],
    ["aprovacao-automatica", onOff(row.auto_approve_enabled)],
    ["consultas", typeof row.bureau_store_enabled === "boolean" ? (row.bureau_store_enabled ? "Ativa nas lojas" : "Desligada nas lojas") : null],
    ["tarifas", [pct(row.commission_rate_bps), money(row.monthly_fee_cents)].filter(Boolean).join(" · ") || null],
    ["cobranca", row.late_fee_bps != null ? [`${pct(row.late_fee_bps)} + ${pct(row.late_interest_monthly_bps)}/mês`, before > 0 || after.length ? `${before > 0 ? 1 + (before > 1 ? 1 : 0) : 0} antes, ${after.length} depois` : null].filter(Boolean).join(" · ") : null],
    ["descontos", row.agreement_max_discount_bps != null ? `até ${pct(row.agreement_max_discount_bps)}` : null],
    ["ofertas", onOff(row.agreement_offers_enabled)],
    ["repasses", typeof row.payout_daily_batch === "boolean" ? (row.payout_daily_batch ? `Diário · mín. ${money(row.payout_batch_min_cents)}` : "Por antecipação") : null],
    ["contato", typeof row.beneficiary_legal_name === "string" && row.beneficiary_legal_name.trim() ? "Preenchido" : "Incompleto"],
    ["avisos", noticeActive ? "Aviso ativo" : "Nenhum aviso"],
    ["atendimento", row.hours_start != null && row.hours_end != null ? `${row.hours_start}h às ${row.hours_end}h${row.require_operator_mfa ? " · 2 etapas" : ""}` : null],
    ["indicacoes", onOff(row.referral_enabled)],
  ];
  return Object.fromEntries(entries.filter((entry): entry is [SettingsSection, string] => Boolean(entry[1])));
}

/** One read per request, shared by the layout menu and the overview page. */
export const loadSettingsSummaries = cache(async (client: SupabaseClient) => {
  const { data, error } = await client.from("platform_settings").select(COLUMNS).eq("singleton", true).maybeSingle();
  return error ? {} : summarizeSettings(data as Row | null);
});
