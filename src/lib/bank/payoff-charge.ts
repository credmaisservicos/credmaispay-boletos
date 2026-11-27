import "server-only";
import { cancelOpenCharge, createPixCharge, getBankConfig } from "@/lib/bank/asaas";
import { cancelReservedBoletos } from "@/lib/bank/reserved-boletos";
import { customerRpc, sha256 } from "@/lib/customer/session";
import { logger } from "@/lib/logger";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export type PayoffItem = { installment_id: string; installment_number: number; due_on: string; amount_cents: number; late_charges_cents: number; discount_cents: number; pay_cents: number };
export type SalePayoff = {
  sale_id: string; protocol: string; payer_name: string; payer_cpf: string; payer_email: string | null;
  original_cents: number; discount_cents: number; amount_cents: number; items: PayoffItem[];
  last_charge_id: string | null; pix_copy_paste: string | null; pix_expires_at: string | null;
};
export type PayoffPix = { copyPaste: string; expiresAt: string; amountCents: number };
export type PayoffPixResult = { ok: true; pix: PayoffPix } | { ok: false; reason: "not_found" | "not_configured" | "failed" | "boleto_replacement_failed" };

/** Today's payoff of the customer's sale (session and ownership checked by the database), or null. */
export async function loadSalePayoff(token: string, saleId: string) {
  return customerRpc<SalePayoff>("customer_sale_payoff", { p_token: token, p_sale_id: saleId });
}

/**
 * Pix for the early payoff of a sale. The database computes the amount (open installments, add-on of future ones
 * removed, late charges on overdue ones) and recomputes it when the server attaches the charge with the service
 * role. An active Pix with today's amount is reused. The bank webhook settles every covered installment.
 */
export async function issuePayoffPix(token: string, saleId: string): Promise<PayoffPixResult> {
  const payoff = await loadSalePayoff(token, saleId);
  if (!payoff) return { ok: false, reason: "not_found" };
  let amountCents = Number(payoff.amount_cents);
  if (payoff.pix_copy_paste && payoff.pix_expires_at && new Date(payoff.pix_expires_at).getTime() > Date.now() + 5 * 60_000) {
    return { ok: true, pix: { copyPaste: payoff.pix_copy_paste, expiresAt: payoff.pix_expires_at, amountCents } };
  }
  const config = getBankConfig();
  const admin = createSupabaseAdminClient();
  if (!config || !admin) return { ok: false, reason: "not_configured" };
  const { data: reservation, error: reservationError } = await admin.rpc("reserve_sale_payoff", { p_sale_id: payoff.sale_id, p_amount_cents: amountCents });
  if (reservationError || reservation?.unavailable || reservation?.busy) return { ok: false, reason: reservation?.unavailable ? "not_found" : "failed" };
  if (reservation?.copyPaste && reservation?.expiresAt) {
    return { ok: true, pix: { copyPaste: String(reservation.copyPaste), expiresAt: String(reservation.expiresAt), amountCents: Number(reservation.amountCents) } };
  }
  const reservationId = typeof reservation?.reservation_id === "string" ? reservation.reservation_id : null;
  if (!reservationId) return { ok: false, reason: "failed" };
  amountCents = Number(reservation.amount_cents);
  if (!Number.isSafeInteger(amountCents) || amountCents <= 0) {
    await admin.rpc("release_sale_payment_creation", { p_reservation_id: reservationId });
    return { ok: false, reason: "failed" };
  }
  // Key per sale, amount and previous charge: repeated taps reuse the charge; a new amount or an expired one gets a new one.
  const previousChargeId = typeof reservation.previous_charge_id === "string" ? reservation.previous_charge_id : null;
  const previous = previousChargeId ? previousChargeId.replace(/[^A-Za-z0-9]/g, "").slice(-12) : "inicial";
  let chargeId: string | null = null;
  let attachmentAttempted = false;
  const releaseReservation = async () => { await admin.rpc("release_sale_payment_creation", { p_reservation_id: reservationId }); };
  const cancelUnattached = async () => {
    if (!chargeId) return;
    try {
      if (!(await cancelOpenCharge(config, chargeId))) logger.warn({ saleId }, "Unattached payoff Pix was already paid or closed");
    } catch (caught) {
      logger.error({ saleId, code: caught instanceof Error ? caught.message : "unknown" }, "Could not cancel unattached payoff Pix");
    }
  };
  if (previousChargeId) {
    try {
      if (!(await cancelOpenCharge(config, previousChargeId))) {
        logger.warn({ saleId }, "Previous payoff Pix was not confirmed unpaid before replacement");
        await releaseReservation().catch(() => undefined);
        return { ok: false, reason: "failed" };
      }
    } catch (caught) {
      logger.warn({ saleId, code: caught instanceof Error ? caught.message : "unknown" }, "Could not cancel previous payoff Pix before replacement");
      await releaseReservation().catch(() => undefined);
      return { ok: false, reason: "failed" };
    }
  }
  if (reservation.boleto_charge_ids != null && !await cancelReservedBoletos(admin, config, reservationId, reservation.boleto_charge_ids)) {
    await releaseReservation().catch(() => undefined);
    return { ok: false, reason: "boleto_replacement_failed" };
  }
  try {
    const charge = await createPixCharge(config, {
      amountCents, previousChargeId: previousChargeId ?? undefined,
      description: `Quitacao ${payoff.protocol} - CredMaisPay`,
      externalReference: `payoff:${payoff.sale_id}`,
      expiresInSeconds: 86_400,
      payer: { name: payoff.payer_name, email: payoff.payer_email ?? undefined, document: payoff.payer_cpf },
      idempotencyKey: `quitacao-${payoff.sale_id}-${amountCents}-${previous}`,
    });
    chargeId = charge.id;
    if (!charge.id || !charge.copyPaste) { await cancelUnattached(); await releaseReservation(); return { ok: false, reason: "failed" }; }
    attachmentAttempted = true;
    const attachment = {
      p_sale_id: payoff.sale_id, p_reservation_id: reservationId, p_charge_id: charge.id, p_copy_paste: charge.copyPaste, p_expires_at: charge.expiresAt, p_amount_cents: amountCents,
    };
    const recorded = await admin.rpc("attach_customer_app_sale_payoff_charge", {
      ...attachment, p_session_hash: sha256(token),
    });
    // The schema cache can lag a migration. PGRST202 means PostgREST did not execute the RPC.
    const { error } = recorded.error?.code === "PGRST202"
      ? await admin.rpc("attach_reserved_sale_payoff_charge", attachment)
      : recorded;
    if (error) {
      logger.error({ code: error.code, saleId }, "Failed to attach payoff charge");
      if (error.code) { await cancelUnattached(); await releaseReservation(); }
      return { ok: false, reason: "failed" };
    }
    return { ok: true, pix: { copyPaste: charge.copyPaste, expiresAt: charge.expiresAt, amountCents } };
  } catch (caught) {
    if (!attachmentAttempted && chargeId) { await cancelUnattached(); await releaseReservation(); }
    logger.warn({ saleId, code: caught instanceof Error ? caught.message : "unknown" }, "Payoff Pix creation failed");
    return { ok: false, reason: "failed" };
  }
}
