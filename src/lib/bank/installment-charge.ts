import "server-only";
import { createPixCharge, getBankConfig } from "@/lib/bank/credmaispay";
import { customerRpc } from "@/lib/customer/session";
import { logger } from "@/lib/logger";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

type Target = {
  installment_id: string; amount_cents: number; protocol: string; payer_name: string; payer_cpf: string; payer_email: string | null;
  charge_id: string | null; pix_copy_paste: string | null; pix_expires_at: string | null; has_boleto: boolean;
};
export type InstallmentPix = { copyPaste: string; expiresAt: string; amountCents: number };
export type InstallmentPixResult = { ok: true; pix: InstallmentPix } | { ok: false; reason: "not_found" | "has_boleto" | "not_configured" | "failed" };

/**
 * Pix for one installment, asked by the customer in the app. The database checks the session token and that
 * the installment is theirs and payable, and gives the amount (with late charges when overdue); only the server
 * creates the charge and attaches it with the service role. An active Pix is reused, so repeated taps do not
 * create new charges. The bank webhook settles the installment (installments.provider_charge_id).
 */
export async function issueInstallmentPix(token: string, saleId: string, number: number): Promise<InstallmentPixResult> {
  const rows = await customerRpc<Target[]>("customer_installment_pix_target", { p_token: token, p_sale_id: saleId, p_number: number });
  const target = rows?.[0];
  if (!target) return { ok: false, reason: "not_found" };
  if (target.has_boleto) return { ok: false, reason: "has_boleto" };
  const amountCents = Number(target.amount_cents);
  if (target.pix_copy_paste && target.pix_expires_at && new Date(target.pix_expires_at).getTime() > Date.now() + 5 * 60_000) {
    return { ok: true, pix: { copyPaste: target.pix_copy_paste, expiresAt: target.pix_expires_at, amountCents } };
  }
  const config = getBankConfig();
  const admin = createSupabaseAdminClient();
  if (!config || !admin) return { ok: false, reason: "not_configured" };
  // A new key per previous charge and amount: the same tap returns the same charge, a new day (late charges) a new one.
  const previous = target.charge_id ? String(target.charge_id).replace(/[^A-Za-z0-9]/g, "").slice(-12) : "inicial";
  try {
    const charge = await createPixCharge(config, {
      amountCents,
      description: `Parcela ${number} ${target.protocol} - CredMaisPay`,
      externalReference: `installment:${target.installment_id}`,
      expiresInSeconds: 86_400,
      payer: { name: target.payer_name, email: target.payer_email ?? undefined, document: target.payer_cpf },
      idempotencyKey: `parcela-${target.installment_id}-${amountCents}-${previous}`,
    });
    if (!charge.id || !charge.copyPaste) return { ok: false, reason: "failed" };
    const { error } = await admin.rpc("attach_installment_charge", {
      p_installment_id: target.installment_id, p_charge_id: charge.id, p_copy_paste: charge.copyPaste, p_expires_at: charge.expiresAt, p_amount_cents: amountCents,
    });
    if (error) {
      logger.error({ code: error.code, saleId, number }, "Failed to attach installment charge");
      return { ok: false, reason: "failed" };
    }
    return { ok: true, pix: { copyPaste: charge.copyPaste, expiresAt: charge.expiresAt, amountCents } };
  } catch (caught) {
    logger.warn({ saleId, number, code: caught instanceof Error ? caught.message : "unknown" }, "Installment Pix creation failed");
    return { ok: false, reason: "failed" };
  }
}
