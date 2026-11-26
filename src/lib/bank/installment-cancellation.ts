import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cancelOpenCharge, getBankConfig } from "@/lib/bank/asaas";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import type { Database } from "@/lib/supabase/database.types";

export async function cancelInstallmentCharges(client: SupabaseClient<Database>, installmentId: string) {
  const admin = createSupabaseAdminClient();
  if (!admin) return null;
  const { data, error } = await client.rpc("reserve_installment_cancellation", { p_installment_id: installmentId });
  if (error || !data || typeof data !== "object" || Array.isArray(data) || typeof data.reservation_id !== "string"
    || !Array.isArray(data.charge_ids)) return null;
  const config = getBankConfig();
  const chargeIds = data.charge_ids;
  if (!chargeIds.every((id): id is string => typeof id === "string" && /^asaas:(sandbox|production):pay_[A-Za-z0-9_-]{1,80}$/.test(id)
    && id.split(":")[1] === config?.environment)) return null;
  if (config) {
    for (const chargeId of chargeIds) if (!(await cancelOpenCharge(config, chargeId))) return null;
  }
  const { error: verificationError } = await admin.rpc("verify_installment_cancellation", {
    p_reservation_id: data.reservation_id, p_charge_ids: chargeIds,
  });
  return verificationError ? null : data.reservation_id;
}
