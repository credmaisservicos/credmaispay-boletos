import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cancelOpenCharge, getBankConfig } from "@/lib/bank/asaas";
import { cancelReservedBoletos } from "@/lib/bank/reserved-boletos";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import type { Database } from "@/lib/supabase/database.types";

type AgreementTerms = {
  p_sale_id: string;
  p_installment_ids: string[];
  p_discount_bps: number;
  p_entry_cents: number;
  p_installment_count: number;
  p_first_due_on: string;
};

export async function prepareAgreementBoletos(client: SupabaseClient, target: AgreementTerms | { p_proposal_id: string }) {
  const admin = createSupabaseAdminClient();
  if (!admin) return null;
  const { data, error } = await client.rpc("reserve_agreement_boletos", target);
  if (error || typeof data?.reservation_id !== "string") return null;
  const id: string = data.reservation_id;
  const release = async () => { await admin.rpc("release_sale_payment_creation", { p_reservation_id: id }); };
  const config = getBankConfig();
  if (!Array.isArray(data.boleto_charge_ids) || (data.boleto_charge_ids.length > 0
    && (!config || !await cancelReservedBoletos(admin, config, id, data.boleto_charge_ids)))) {
    await release().catch(() => undefined);
    return null;
  }
  return { id, release };
}

export async function closeAgreementCharges(client: SupabaseClient<Database>, agreementId: string) {
  const { data: charges, error } = await client.rpc("agreement_cancellation_charge_ids", { p_agreement_id: agreementId });
  if (error || !Array.isArray(charges)) return false;
  if (!charges.length) return true;

  const config = getBankConfig();
  if (!config || charges.some((id) => !/^asaas:(sandbox|production):pay_[A-Za-z0-9_-]{1,80}$/.test(id)
    || id.split(":")[1] !== config.environment)) return false;

  const admin = createSupabaseAdminClient();
  if (!admin) return false;
  for (const id of charges) {
    if (!await cancelOpenCharge(config, id)) return false;
    const { error: reconcileError } = await admin.rpc("reconcile_cancelled_agreement_charge", {
      p_agreement_id: agreementId, p_charge_id: id,
    });
    if (reconcileError) return false;
  }
  return true;
}
