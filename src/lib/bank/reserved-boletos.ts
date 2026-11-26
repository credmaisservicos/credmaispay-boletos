import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cancelOpenCharge, type BankConfig } from "@/lib/bank/asaas";
import { logger } from "@/lib/logger";

/** Preserve each confirmed cancellation even if another boleto has already been paid. */
export async function cancelReservedBoletos(admin: SupabaseClient, config: BankConfig, reservationId: string, chargeIds: unknown) {
  if (!Array.isArray(chargeIds) || chargeIds.length > 48) return false;
  const pattern = /^asaas:(sandbox|production):pay_[A-Za-z0-9_-]{1,80}$/;
  if (chargeIds.some(id => typeof id !== "string" || !pattern.test(id) || id.split(":")[1] !== config.environment)) return false;
  try {
    for (const id of chargeIds) {
      if (!await cancelOpenCharge(config, id)) return false;
      const { error } = await admin.rpc("reconcile_reserved_installment_boleto", { p_reservation_id: reservationId, p_charge_id: id });
      if (error) throw new Error(error.code);
    }
    return true;
  } catch (error) {
    logger.warn({ reservationId, code: error instanceof Error ? error.message : "unknown" }, "Reserved boleto cancellation incomplete");
    return false;
  }
}
