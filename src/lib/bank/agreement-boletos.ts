import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getBankConfig } from "@/lib/bank/asaas";
import { cancelReservedBoletos } from "@/lib/bank/reserved-boletos";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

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
