import "server-only";
import { cancelOpenCharge, createPixCharge, getBankConfig } from "@/lib/bank/asaas";
import { customerRpc } from "@/lib/customer/session";
import { logger } from "@/lib/logger";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

type Target = {
  installment_id: string; amount_cents: number; protocol: string; payer_name: string; payer_cpf: string; payer_email: string | null;
  charge_id: string | null; pix_copy_paste: string | null; pix_expires_at: string | null; has_boleto: boolean;
};
type AgreementTarget = Omit<Target, "installment_id" | "has_boleto"> & { agreement_installment_id: string };
export type InstallmentPix = { copyPaste: string; expiresAt: string; amountCents: number };
export type InstallmentPixResult = { ok: true; pix: InstallmentPix } | { ok: false; reason: "not_found" | "has_boleto" | "not_configured" | "failed" };

/**
 * Creates (or reuses) the Pix of a target the database already checked and priced, and attaches it with the
 * service role. An active Pix is reused, so repeated taps do not create new charges.
 */
async function chargeTarget(target: AgreementTarget & { id: string }, options: { description: string; reference: string; key: string; log: Record<string, unknown> }): Promise<InstallmentPixResult> {
  let amountCents = Number(target.amount_cents);
  let previousChargeId = target.charge_id;
  const admin = createSupabaseAdminClient();
  if (!admin) return { ok: false, reason: "not_configured" };
  let reservationId: string | null = null;
  if (options.reference === "installment") {
    const { data: reserved, error } = await admin.rpc("reserve_installment_pix", { p_installment_id: target.id });
    if (error) return { ok: false, reason: "failed" };
    if (reserved?.unavailable) return { ok: false, reason: "not_found" };
    if (reserved?.busy) return { ok: false, reason: "failed" };
    if (reserved?.copyPaste) return { ok: true, pix: reserved as InstallmentPix };
    if (typeof reserved?.reservation_id !== "string") return { ok: false, reason: "failed" };
    reservationId = reserved.reservation_id;
    amountCents = Number(reserved.amount_cents);
    previousChargeId = typeof reserved.previous_charge_id === "string" ? reserved.previous_charge_id : null;
    if (!Number.isSafeInteger(amountCents) || amountCents <= 0) {
      await admin.rpc("release_sale_payment_creation", { p_reservation_id: reservationId });
      return { ok: false, reason: "failed" };
    }
  } else {
    // Re-read under the debt lock: validity and the emitted amount can differ from the initial quote.
    const { data: current, error: readError } = await admin.rpc("complete_installment_pix", { p_kind: options.reference, p_id: target.id });
    if (readError) return { ok: false, reason: "failed" };
    if (current?.unavailable) return { ok: false, reason: "not_found" };
    if (current) return { ok: true, pix: current as InstallmentPix };
  }
  const config = getBankConfig();
  if (!config) {
    if (reservationId) await admin.rpc("release_sale_payment_creation", { p_reservation_id: reservationId });
    return { ok: false, reason: "not_configured" };
  }
  const releaseReservation = async () => {
    if (reservationId) await admin.rpc("release_sale_payment_creation", { p_reservation_id: reservationId });
  };
  // A new key per previous charge and amount: the same tap returns the same charge, a new day (late charges) a new one.
  const previous = previousChargeId ? String(previousChargeId).replace(/[^A-Za-z0-9]/g, "").slice(-12) : "inicial";
  let createdChargeId: string | null = null;
  let attachmentAttempted = false;
  const cancelUnattached = async () => {
    if (!createdChargeId) return;
    try {
      if (!(await cancelOpenCharge(config, createdChargeId))) logger.warn({ ...options.log }, "Unattached installment Pix was already paid or closed");
    } catch (caught) {
      logger.error({ ...options.log, code: caught instanceof Error ? caught.message : "unknown" }, "Could not cancel unattached installment Pix");
    }
  };
  try {
    const charge = await createPixCharge(config, {
      amountCents, previousChargeId: previousChargeId ?? undefined,
      description: options.description,
      externalReference: `${options.reference}:${target.id}`,
      expiresInSeconds: 86_400,
      payer: { name: target.payer_name, email: target.payer_email ?? undefined, document: target.payer_cpf },
      idempotencyKey: `${options.key}-${target.id}-${amountCents}-${previous}`,
    });
    createdChargeId = charge.id;
    if (!charge.id || !charge.copyPaste) { await cancelUnattached(); await releaseReservation(); return { ok: false, reason: "failed" }; }
    const rpc = reservationId ? "attach_reserved_installment_pix" : "complete_installment_pix";
    const args = reservationId
      ? { p_installment_id: target.id, p_reservation_id: reservationId, p_charge_id: charge.id, p_copy_paste: charge.copyPaste, p_expires_at: charge.expiresAt, p_amount_cents: amountCents }
      : { p_kind: options.reference, p_id: target.id, p_charge_id: charge.id, p_copy_paste: charge.copyPaste, p_expires_at: charge.expiresAt, p_amount_cents: amountCents };
    attachmentAttempted = true;
    const { data: attached, error } = await admin.rpc(rpc, args);
    if (error) {
      logger.error({ code: error.code, ...options.log }, "Failed to attach installment charge");
      if (error.code) { await cancelUnattached(); await releaseReservation(); }
      return { ok: false, reason: "failed" };
    }
    if (!attached || attached.unavailable) {
      await cancelUnattached();
      await releaseReservation();
      return { ok: false, reason: "failed" };
    }
    return { ok: true, pix: attached as InstallmentPix };
  } catch (caught) {
    if (!attachmentAttempted && createdChargeId) { await cancelUnattached(); await releaseReservation(); }
    logger.warn({ ...options.log, code: caught instanceof Error ? caught.message : "unknown" }, "Installment Pix creation failed");
    return { ok: false, reason: "failed" };
  }
}

const installmentCharge = (target: Target | undefined, number: number, log: Record<string, unknown>): Promise<InstallmentPixResult> | InstallmentPixResult => {
  if (!target) return { ok: false, reason: "not_found" };
  if (target.has_boleto) return { ok: false, reason: "has_boleto" };
  return chargeTarget({ ...target, agreement_installment_id: target.installment_id, id: target.installment_id }, {
    description: `Parcela ${number} ${target.protocol} - CredCompras`, reference: "installment", key: "parcela",
    log,
  });
};

/**
 * Pix for one installment, asked by the customer in the app. The database checks the session token and that
 * the installment is theirs and payable, and gives the amount (with late charges when overdue); only the server
 * creates the charge and attaches it with the service role. The bank webhook settles the installment
 * (installments.provider_charge_id).
 */
export async function issueInstallmentPix(token: string, saleId: string, number: number): Promise<InstallmentPixResult> {
  const rows = await customerRpc<Target[]>("customer_installment_pix_target", { p_token: token, p_sale_id: saleId, p_number: number });
  return installmentCharge(rows?.[0], number, { saleId, number });
}

/** Same Pix asked from the portal link: the database checks the secret link instead of a session. */
export async function issuePortalInstallmentPix(portalToken: string, number: number): Promise<InstallmentPixResult> {
  const rows = await customerRpc<Target[]>("portal_installment_pix_target", { p_token: portalToken, p_number: number });
  return installmentCharge(rows?.[0], number, { portal: true, number });
}

/** Agreement Pix from the carnet link: the resolver checks the token, sale and payable agreement before admin access. */
export async function issuePortalAgreementPix(portalToken: string, number: number): Promise<InstallmentPixResult> {
  const rows = await customerRpc<AgreementTarget[]>("portal_agreement_pix_target", { p_token: portalToken, p_number: number });
  const target = rows?.[0];
  if (!target) return { ok: false, reason: "not_found" };
  return chargeTarget({ ...target, id: target.agreement_installment_id }, {
    description: `Acordo ${number} ${target.protocol} - CredCompras`, reference: "agreement_installment", key: "acordo",
    log: { portal: true, agreementNumber: number },
  });
}

/** Same Pix asked from the payment link of a reminder: the database checks the link token instead of a session. */
export async function issuePayLinkInstallmentPix(linkToken: string, number: number): Promise<InstallmentPixResult> {
  const rows = await customerRpc<Target[]>("pay_link_installment_pix_target", { p_token: linkToken, p_number: number });
  return installmentCharge(rows?.[0], number, { payLink: true, number });
}

/** Agreement installment Pix from the payment link (link, active agreement and open installment checked by the database). */
export async function issuePayLinkAgreementPix(linkToken: string, number: number): Promise<InstallmentPixResult> {
  const rows = await customerRpc<AgreementTarget[]>("pay_link_agreement_pix_target", { p_token: linkToken, p_number: number });
  const target = rows?.[0];
  if (!target) return { ok: false, reason: "not_found" };
  return chargeTarget({ ...target, id: target.agreement_installment_id }, {
    description: `Acordo ${number} ${target.protocol} - CredCompras`, reference: "agreement_installment", key: "acordo",
    log: { payLink: true, agreementNumber: number },
  });
}

/**
 * Pix for one agreement installment, asked by the customer in the app (session, ownership and active agreement
 * checked by the database). The bank webhook settles it (agreement_installments.pix_charge_id).
 */
export async function issueAgreementInstallmentPix(token: string, saleId: string, number: number): Promise<InstallmentPixResult> {
  const rows = await customerRpc<AgreementTarget[]>("customer_agreement_pix_target", { p_token: token, p_sale_id: saleId, p_number: number });
  const target = rows?.[0];
  if (!target) return { ok: false, reason: "not_found" };
  return chargeTarget({ ...target, id: target.agreement_installment_id }, {
    description: `Acordo ${number} ${target.protocol} - CredCompras`, reference: "agreement_installment", key: "acordo",
    log: { saleId, agreementNumber: number },
  });
}
