import "server-only";
import { createPixCharge, getBankConfig } from "@/lib/bank/asaas";
import { customerRpc } from "@/lib/customer/session";
import { logger } from "@/lib/logger";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export type PayoffItem = { installment_id: string; installment_number: number; due_on: string; amount_cents: number; late_charges_cents: number; discount_cents: number; pay_cents: number };
export type SalePayoff = {
  sale_id: string; protocol: string; payer_name: string; payer_cpf: string; payer_email: string | null;
  original_cents: number; discount_cents: number; amount_cents: number; items: PayoffItem[];
  last_charge_id: string | null; pix_copy_paste: string | null; pix_expires_at: string | null;
};
export type PayoffPix = { copyPaste: string; expiresAt: string; amountCents: number };
export type PayoffPixResult = { ok: true; pix: PayoffPix } | { ok: false; reason: "not_found" | "not_configured" | "failed" };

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
  const amountCents = Number(payoff.amount_cents);
  if (payoff.pix_copy_paste && payoff.pix_expires_at && new Date(payoff.pix_expires_at).getTime() > Date.now() + 5 * 60_000) {
    return { ok: true, pix: { copyPaste: payoff.pix_copy_paste, expiresAt: payoff.pix_expires_at, amountCents } };
  }
  const config = getBankConfig();
  const admin = createSupabaseAdminClient();
  if (!config || !admin) return { ok: false, reason: "not_configured" };
  // Key per sale, amount and previous charge: repeated taps reuse the charge; a new amount or an expired one gets a new one.
  const previous = payoff.last_charge_id ? payoff.last_charge_id.replace(/[^A-Za-z0-9]/g, "").slice(-12) : "inicial";
  try {
    const charge = await createPixCharge(config, {
      amountCents, previousChargeId: payoff.last_charge_id ?? undefined,
      description: `Quitacao ${payoff.protocol} - CredMaisPay`,
      externalReference: `payoff:${payoff.sale_id}`,
      expiresInSeconds: 86_400,
      payer: { name: payoff.payer_name, email: payoff.payer_email ?? undefined, document: payoff.payer_cpf },
      idempotencyKey: `quitacao-${payoff.sale_id}-${amountCents}-${previous}`,
    });
    if (!charge.id || !charge.copyPaste) return { ok: false, reason: "failed" };
    const { error } = await admin.rpc("attach_sale_payoff_charge", {
      p_sale_id: payoff.sale_id, p_charge_id: charge.id, p_copy_paste: charge.copyPaste, p_expires_at: charge.expiresAt, p_amount_cents: amountCents,
    });
    if (error) {
      logger.error({ code: error.code, saleId }, "Failed to attach payoff charge");
      return { ok: false, reason: "failed" };
    }
    return { ok: true, pix: { copyPaste: charge.copyPaste, expiresAt: charge.expiresAt, amountCents } };
  } catch (caught) {
    logger.warn({ saleId, code: caught instanceof Error ? caught.message : "unknown" }, "Payoff Pix creation failed");
    return { ok: false, reason: "failed" };
  }
}
