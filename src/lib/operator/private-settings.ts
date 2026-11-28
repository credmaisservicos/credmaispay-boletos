import "server-only";
import { redirect } from "next/navigation";
import { requireOperatorPermission } from "@/lib/operator/context";
import { isPreviewMode } from "@/lib/preview/client";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

type PrivatePlatformSettings = {
  approval: { auto_approve_enabled: boolean; auto_approve_max_cents: number; auto_approve_min_paid: number; credit_second_review_threshold_cents: number };
  discounts: { agreement_max_discount_bps: number };
  offers: {
    agreement_offers_enabled: boolean;
    agreement_offer_max_installments: number;
    agreement_offer_min_part_cents: number;
    agreement_offer_max_overdue_days: number;
    agreement_offer_discount_bps: number;
  };
  payouts: { payout_daily_batch: boolean; payout_batch_min_cents: number; dual_approval_limit_cents: number | null; payout_auto_limit_cents: number | null };
  privacy: { lgpd_retention_years: number };
};

const columns: Record<keyof PrivatePlatformSettings, string> = {
  approval: "auto_approve_enabled, auto_approve_max_cents, auto_approve_min_paid, credit_second_review_threshold_cents",
  discounts: "agreement_max_discount_bps",
  offers: "agreement_offers_enabled, agreement_offer_max_installments, agreement_offer_min_part_cents, agreement_offer_max_overdue_days, agreement_offer_discount_bps",
  payouts: "payout_daily_batch, payout_batch_min_cents, dual_approval_limit_cents, payout_auto_limit_cents",
  privacy: "lgpd_retention_years",
};

/** These columns are private: authenticate the administrator before reading with the server key. */
export async function readPrivatePlatformSettings<Area extends keyof PrivatePlatformSettings>(area: Area): Promise<PrivatePlatformSettings[Area]> {
  const { client: sessionClient } = await requireOperatorPermission("admin");
  const preview = await isPreviewMode();
  if (!preview) {
    const { data: mfaRequired, error: mfaError } = await sessionClient.rpc("operator_mfa_required");
    if (mfaError || typeof mfaRequired !== "boolean") throw new Error("Não foi possível verificar o acesso às configurações.");
    if (mfaRequired) redirect("/operador/conta");
  }
  const client = preview ? sessionClient : createSupabaseAdminClient();
  if (!client) throw new Error("Não foi possível carregar as configurações.");
  const { data, error } = await client.from("platform_settings").select(columns[area]).eq("singleton", true).maybeSingle<PrivatePlatformSettings[Area]>();
  if (error || !data) throw new Error("Não foi possível carregar as configurações.");
  return data;
}
