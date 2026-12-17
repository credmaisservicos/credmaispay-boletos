import "server-only";
import { createHash } from "node:crypto";
import { cancelOpenCharge, createPixCharge, getBankConfig } from "@/lib/bank/asaas";
import { cancelReservedBoletos } from "@/lib/bank/reserved-boletos";
import { customerRpc } from "@/lib/customer/session";
import { logger } from "@/lib/logger";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

type BundleQuote = {
  sale_id: string; protocol: string; payer_name: string; payer_cpf: string; payer_email: string | null; numbers: number[];
  items: { installment_number: number; pay_cents: number }[]; amount_cents: number;
};
export type BundlePix = { copyPaste: string; expiresAt: string; amountCents: number; count: number; numbers: number[] };
export type BundlePixResult = { ok: true; pix: BundlePix } | { ok: false; reason: "not_found" | "not_configured" | "failed" | "boleto_replacement_failed" };

/**
 * One Pix for several overdue installments of a purchase. The database checks the caller (app session or payment
 * link), that every chosen installment is open and overdue, and computes the total with late charges; it recomputes
 * it when the server attaches the charge with the service role. An active Pix for the same installments and amount
 * is reused. The bank webhook settles each installment (installment_bundles.charge_id).
 */
export async function issueBundlePix(source: { token: string; saleId: string } | { linkToken: string }, numbers: number[]): Promise<BundlePixResult> {
  const quote = "linkToken" in source
    ? await customerRpc<BundleQuote>("pay_link_bundle", { p_token: source.linkToken, p_numbers: numbers })
    : await customerRpc<BundleQuote>("customer_installment_bundle", { p_token: source.token, p_sale_id: source.saleId, p_numbers: numbers });
  if (!quote) return { ok: false, reason: "not_found" };
  let amountCents = Number(quote.amount_cents);
  const count = quote.items.length;
  const config = getBankConfig();
  const admin = createSupabaseAdminClient();
  if (!config || !admin) return { ok: false, reason: "not_configured" };
  const { data: reservation, error: reservationError } = await admin.rpc("reserve_installment_bundle", {
    p_sale_id: quote.sale_id, p_numbers: quote.numbers,
  });
  if (reservationError) {
    logger.error({ code: reservationError.code, saleId: quote.sale_id }, "Failed to reserve installment bundle");
    return { ok: false, reason: "failed" };
  }
  if (!reservation || reservation.unavailable) return { ok: false, reason: "not_found" };
  if (reservation.busy) return { ok: false, reason: "failed" };
  if (typeof reservation.copyPaste === "string" && typeof reservation.expiresAt === "string"
    && Date.parse(reservation.expiresAt) > Date.now() && typeof reservation.amountCents === "number") {
    const existingNumbers = parseBundleNumbers(reservation.numbers);
    return { ok: true, pix: { copyPaste: reservation.copyPaste, expiresAt: reservation.expiresAt,
      amountCents: reservation.amountCents, count: existingNumbers?.length ?? count, numbers: existingNumbers ?? quote.numbers } };
  }
  const reservationId = typeof reservation.reservation_id === "string" ? reservation.reservation_id : null;
  const reservedNumbers = parseBundleNumbers(reservation.numbers);
  amountCents = Number(reservation.amount_cents);
  if (!reservationId || !reservedNumbers || !Number.isSafeInteger(amountCents) || amountCents <= 0) {
    if (reservationId) await admin.rpc("release_sale_payment_creation", { p_reservation_id: reservationId });
    return { ok: false, reason: "failed" };
  }
  // Key per sale, installments, amount and previous charge: repeated taps reuse the charge; a new day gets a new one.
  const previousChargeId = typeof reservation.previous_charge_id === "string" ? reservation.previous_charge_id : null;
  const previous = previousChargeId ? previousChargeId.replace(/[^A-Za-z0-9]/g, "").slice(-12) : "inicial";
  const releaseReservation = async () => { await admin.rpc("release_sale_payment_creation", { p_reservation_id: reservationId }); };
  if (reservation.boleto_charge_ids != null && !await cancelReservedBoletos(admin, config, reservationId, reservation.boleto_charge_ids)) {
    await releaseReservation().catch(() => undefined);
    return { ok: false, reason: "boleto_replacement_failed" };
  }
  let chargeId: string | null = null;
  let attachmentAttempted = false;
  const cancelUnattached = async () => {
    if (!chargeId) return false;
    try {
      const cancelled = await cancelOpenCharge(config, chargeId);
      if (!cancelled) logger.warn({ saleId: quote.sale_id }, "Unattached bundle Pix was already paid or closed");
      return cancelled;
    } catch (caught) {
      logger.error({ saleId: quote.sale_id, code: caught instanceof Error ? caught.message : "unknown" }, "Could not cancel unattached bundle Pix");
      return false;
    }
  };
  try {
    const charge = await createPixCharge(config, {
      amountCents, previousChargeId: previousChargeId ?? undefined,
      description: `Parcelas ${reservedNumbers.join(", ")} ${quote.protocol} - CredCompras`,
      externalReference: `bundle:${quote.sale_id}`,
      expiresInSeconds: 86_400,
      payer: { name: quote.payer_name, email: quote.payer_email ?? undefined, document: quote.payer_cpf },
      // The bank accepts keys up to 128 characters: the chosen numbers go in as a short hash.
      idempotencyKey: `parcelas-${quote.sale_id}-${createHash("sha256").update(reservedNumbers.join(",")).digest("hex").slice(0, 12)}-${amountCents}-${previous}`,
    });
    chargeId = charge.id;
    if (!charge.id || !charge.copyPaste) {
      if (await cancelUnattached()) await releaseReservation();
      return { ok: false, reason: "failed" };
    }
    attachmentAttempted = true;
    const { error } = await admin.rpc("attach_reserved_installment_bundle_charge", {
      p_sale_id: quote.sale_id, p_reservation_id: reservationId, p_numbers: reservedNumbers, p_charge_id: charge.id,
      p_copy_paste: charge.copyPaste, p_expires_at: charge.expiresAt, p_amount_cents: amountCents,
    });
    if (error) {
      logger.error({ code: error.code, saleId: quote.sale_id }, "Failed to attach installment bundle charge");
      if (error.code && await cancelUnattached()) await releaseReservation();
      return { ok: false, reason: "failed" };
    }
    return { ok: true, pix: { copyPaste: charge.copyPaste, expiresAt: charge.expiresAt, amountCents, count: reservedNumbers.length, numbers: reservedNumbers } };
  } catch (caught) {
    if (!attachmentAttempted && chargeId && await cancelUnattached()) await releaseReservation();
    logger.warn({ saleId: quote.sale_id, code: caught instanceof Error ? caught.message : "unknown" }, "Installment bundle Pix creation failed");
    return { ok: false, reason: "failed" };
  }
}

/** Installment numbers from a request body: 2 to 48 distinct integers between 1 and 48, or null. */
export function parseBundleNumbers(value: unknown) {
  if (!Array.isArray(value) || value.length < 2 || value.length > 48) return null;
  const numbers = value.map(Number);
  if (numbers.some((number) => !Number.isInteger(number) || number < 1 || number > 48) || new Set(numbers).size !== numbers.length) return null;
  return numbers.sort((a, b) => a - b);
}
