import "server-only";
import { createHash } from "node:crypto";
import { createPixCharge, getBankConfig } from "@/lib/bank/asaas";
import { customerRpc } from "@/lib/customer/session";
import { logger } from "@/lib/logger";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

type BundleQuote = {
  sale_id: string; protocol: string; payer_name: string; payer_cpf: string; payer_email: string | null; numbers: number[];
  items: { installment_number: number; pay_cents: number }[]; amount_cents: number;
  last_charge_id: string | null; pix_copy_paste: string | null; pix_expires_at: string | null;
};
export type BundlePix = { copyPaste: string; expiresAt: string; amountCents: number; count: number };
export type BundlePixResult = { ok: true; pix: BundlePix } | { ok: false; reason: "not_found" | "not_configured" | "failed" };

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
  const amountCents = Number(quote.amount_cents);
  const count = quote.items.length;
  if (quote.pix_copy_paste && quote.pix_expires_at && new Date(quote.pix_expires_at).getTime() > Date.now() + 5 * 60_000) {
    return { ok: true, pix: { copyPaste: quote.pix_copy_paste, expiresAt: quote.pix_expires_at, amountCents, count } };
  }
  const config = getBankConfig();
  const admin = createSupabaseAdminClient();
  if (!config || !admin) return { ok: false, reason: "not_configured" };
  // Key per sale, installments, amount and previous charge: repeated taps reuse the charge; a new day gets a new one.
  const previous = quote.last_charge_id ? quote.last_charge_id.replace(/[^A-Za-z0-9]/g, "").slice(-12) : "inicial";
  try {
    const charge = await createPixCharge(config, {
      amountCents, previousChargeId: quote.last_charge_id ?? undefined,
      description: `Parcelas ${quote.numbers.join(", ")} ${quote.protocol} - CredMaisPay`,
      externalReference: `bundle:${quote.sale_id}`,
      expiresInSeconds: 86_400,
      payer: { name: quote.payer_name, email: quote.payer_email ?? undefined, document: quote.payer_cpf },
      // The bank accepts keys up to 128 characters: the chosen numbers go in as a short hash.
      idempotencyKey: `parcelas-${quote.sale_id}-${createHash("sha256").update(quote.numbers.join(",")).digest("hex").slice(0, 12)}-${amountCents}-${previous}`,
    });
    if (!charge.id || !charge.copyPaste) return { ok: false, reason: "failed" };
    const { error } = await admin.rpc("attach_installment_bundle_charge", {
      p_sale_id: quote.sale_id, p_numbers: quote.numbers, p_charge_id: charge.id, p_copy_paste: charge.copyPaste, p_expires_at: charge.expiresAt, p_amount_cents: amountCents,
    });
    if (error) {
      logger.error({ code: error.code, saleId: quote.sale_id }, "Failed to attach installment bundle charge");
      return { ok: false, reason: "failed" };
    }
    return { ok: true, pix: { copyPaste: charge.copyPaste, expiresAt: charge.expiresAt, amountCents, count } };
  } catch (caught) {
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
