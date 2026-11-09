import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createPixCharge, getBankConfig } from "@/lib/bank/asaas";
import { logger } from "@/lib/logger";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export type StoreFeeChargeResult = "created" | "active" | "not_open" | "not_configured" | "failed";

/**
 * Creates the CredMaisPay Pix charge for a store fee (setup or monthly). The fee is read with the
 * caller's session (RLS proves access); only the server attaches the charge, with the service role.
 */
export async function issueStoreFeeCharge(client: SupabaseClient, feeId: string): Promise<StoreFeeChargeResult> {
  const config = getBankConfig();
  if (!config) return "not_configured";
  const { data: fee } = await client.from("store_fees")
    .select("id, store_id, reference_month, amount_cents, status, charge_id, charge_expires_at")
    .eq("id", feeId).maybeSingle();
  if (!fee || fee.status !== "open") return "not_open";
  if (fee.charge_id && fee.charge_expires_at && new Date(fee.charge_expires_at).getTime() > Date.now()) return "active";
  const { data: store } = await client.from("stores").select("name, legal_name, cnpj, owner_cpf, email").eq("id", fee.store_id).maybeSingle();
  if (!store) return "failed";

  const month = String(fee.reference_month).slice(0, 7);
  const previous = fee.charge_id ? String(fee.charge_id).replace(/[^A-Za-z0-9]/g, "").slice(-12) : "inicial";
  const cnpj = String(store.cnpj || store.owner_cpf || "").toUpperCase().replace(/[^0-9A-Z]/g, "");
  // Reserve the current amount before HTTP so a concurrent local correction cannot race issuance.
  const { error: reservationError } = await client.rpc("reserve_store_fee_charge", {
    p_id: fee.id, p_expected_amount: Number(fee.amount_cents), p_previous_charge: fee.charge_id ?? null,
  });
  if (reservationError) return "failed";
  try {
    const charge = await createPixCharge(config, {
      amountCents: Number(fee.amount_cents), previousChargeId: fee.charge_id ?? undefined,
      description: `Mensalidade CredMaisPay Boletos ${month} - ${store.name}`,
      externalReference: `fee:${fee.id}`,
      expiresInSeconds: 3 * 86_400,
      payer: [11, 14].includes(cnpj.length) ? { name: store.legal_name || store.name, document: cnpj, ...(store.email ? { email: store.email } : {}) } : undefined,
      idempotencyKey: `mensalidade-${fee.id}-${previous}`,
    });
    if (!charge.id || !charge.copyPaste) return "failed";
    // The fee was read with the caller's session (RLS proves access); only the service role attaches it.
    const admin = createSupabaseAdminClient();
    if (!admin) return "not_configured";
    const { error } = await admin.rpc("attach_store_fee_charge", {
      p_fee_id: fee.id, p_charge_id: charge.id, p_copy_paste: charge.copyPaste, p_expires_at: charge.expiresAt,
    });
    if (error) {
      if (error.code === "22023") {
        const { data: current } = await client.from("store_fees").select("charge_id, charge_expires_at").eq("id", fee.id).maybeSingle();
        if (current?.charge_id && current.charge_expires_at && new Date(current.charge_expires_at).getTime() > Date.now()) return "active";
      }
      logger.error({ code: error.code, feeId }, "Failed to attach store fee charge");
      return "failed";
    }
    return "created";
  } catch (caught) {
    logger.warn({ feeId, code: caught instanceof Error ? caught.message : "unknown" }, "Store fee charge creation failed");
    return "failed";
  }
}
