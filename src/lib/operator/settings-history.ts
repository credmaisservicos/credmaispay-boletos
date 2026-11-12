import { settingsDifferences } from "@/lib/operator/setting-labels";

export type SettingsChangeEvent = { id: string; actor_id: string | null; details: unknown; created_at: string };

/**
 * Settings the history can put back to the previous value. Mirrors public.revert_platform_settings
 * (migration 202611120180): 2FA and automatic approval on/off are left out on purpose (they change only
 * through their own form). Lists are rechecked by the database with the rules of their forms.
 */
export const REVERTIBLE_SETTINGS = new Set([
  "default_addon_rate_bps", "default_weekly_rate_bps", "default_fortnightly_rate_bps",
  "commission_rate_bps", "monthly_fee_cents", "setup_fee_cents", "trial_days", "setup_block_days",
  "beneficiary_legal_name", "beneficiary_cnpj", "beneficiary_address", "support_phone", "support_email",
  "late_fee_bps", "late_interest_monthly_bps", "reminder_days_before", "max_installments", "approval_valid_days",
  "auto_approve_max_cents", "auto_approve_min_paid", "agreement_max_discount_bps", "notice_text", "notice_until",
  "hours_start", "hours_end", "operation_goal_cents", "payout_daily_batch", "payout_batch_min_cents",
  "agreement_offers_enabled", "agreement_offer_max_installments", "agreement_offer_min_part_cents",
  "agreement_offer_max_overdue_days", "agreement_offer_discount_bps", "bureau_markup_bps", "bureau_store_enabled",
  "bureau_reuse_days", "referral_enabled", "referral_benefit_text",
  "overdue_reminder_days", "hours_days", "max_installments_by_segment",
  "bureau_default_items", "bureau_quick_items", "bureau_full_items",
]);

/** Newest change (events come newest first) that touched one of the section's settings, limited to those settings. */
export function latestSectionChange(events: SettingsChangeEvent[], keys: readonly string[]) {
  for (const event of events) {
    const differences = settingsDifferences(event.details).filter(([key]) => keys.includes(key));
    if (differences.length) return { ...event, differences, revertible: differences.every(([key]) => REVERTIBLE_SETTINGS.has(key)) };
  }
  return null;
}

/** "12/11" for the "última mudança" line. */
export const shortChangeDate = (iso: string) => new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" }).format(new Date(iso));
