import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { asaasRequest } from "@/lib/bank/asaas-api";
import { cancelOpenCharge, getBankConfig } from "@/lib/bank/asaas";
import { logger } from "@/lib/logger";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

type Reservation = { reservation_id?: string; busy?: boolean; unavailable?: boolean; charge_ids?: unknown; authorizations?: unknown };
type Authorization = { id: string; remote_id: string; environment: "sandbox" | "production" };
const chargePattern = /^asaas:(sandbox|production):[^:]{1,120}$/;
const authorizationPattern = /^[A-Za-z0-9_-]{1,120}$/;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Claim the sale, cancel attached Asaas charges/authorizations, then hide their codes before manual receipt. */
export async function prepareManualWriteoff(kind: "installment" | "entry" | "agreement_installment", id: string, paidOn: string, receivedCents: number | null, client: SupabaseClient, note: string | null = null, requestId: string | null = null) {
  const admin = createSupabaseAdminClient();
  if (!admin) return null;
  let data: unknown;
  let error: { code?: string } | null;
  try {
    ({ data, error } = await admin.rpc("reserve_manual_writeoff_for_confirmation", { p_kind: kind, p_id: id, p_paid_on: paidOn, p_received_cents: receivedCents }));
  } catch {
    return null;
  }
  const reservation = data as Reservation | null;
  if (error || !reservation?.reservation_id || reservation.busy || reservation.unavailable) return null;
  const reservationId = reservation.reservation_id;
  let ready = false;
  let retainReservation = false;
  const cancelledCharges: string[] = [];
  const cancelledAuthorizations: string[] = [];
  const persistConfirmedCancellations = async () => {
    if (!cancelledCharges.length && !cancelledAuthorizations.length) return true;
    try {
      const { error: reconcileError } = await admin.rpc("reconcile_manual_payment_writeoff_cancellations", {
        p_reservation_id: reservationId,
        p_charge_ids: cancelledCharges,
        p_authorization_ids: cancelledAuthorizations,
      });
      if (reconcileError) throw new Error(reconcileError.code ?? "writeoff_reconciliation_failed");
      return true;
    } catch (caught) {
      retainReservation = true;
      logger.error({ kind, code: caught instanceof Error ? caught.message : "unknown" }, "Manual write-off cancellation reconciliation failed");
      return false;
    }
  };
  try {
    const { data: status, error: authorizationError } = await client.rpc("authorize_manual_payment_writeoff", {
      p_reservation_id: reservationId, p_paid_on: paidOn, p_received_cents: receivedCents, p_note: note, p_request_id: requestId,
    });
    if (authorizationError) return null;
    if (status === "awaiting_second" || status === "own_request" || status === "changed") return { status };
    if (status !== "authorized") return null;
    const chargeIds = reservation.charge_ids ?? [];
    const authorizations = reservation.authorizations ?? [];
    if (!Array.isArray(chargeIds) || !Array.isArray(authorizations)) return null;
    const config = getBankConfig();
    if ((chargeIds.length || authorizations.length) && !config) return null;

    // Validate the complete reservation before the first request. Mixed environments must fail closed.
    if (chargeIds.some(chargeId => typeof chargeId !== "string" || !chargePattern.test(chargeId)
      || chargeId.split(":")[1] !== config?.environment)) return null;
    if (authorizations.some(value => {
      if (!value || typeof value !== "object") return true;
      const authorization = value as Record<string, unknown>;
      return typeof authorization.id !== "string" || !uuidPattern.test(authorization.id)
        || typeof authorization.remote_id !== "string" || !authorizationPattern.test(authorization.remote_id)
        || (authorization.environment !== "sandbox" && authorization.environment !== "production")
        || authorization.environment !== config?.environment;
    })) return null;

    for (const chargeId of chargeIds) {
      let cancelled: boolean;
      try {
        cancelled = await cancelOpenCharge(config!, chargeId);
      } catch (caught) {
        retainReservation = true;
        logger.warn({ kind, code: caught instanceof Error ? caught.message : "unknown" }, "Manual write-off charge cancellation is uncertain");
        return null;
      }
      if (!cancelled) return null;
      cancelledCharges.push(chargeId);
    }
    for (const value of authorizations) {
      const authorization = value as Authorization;
      try {
        await asaasRequest(config!, `/pix/automatic/authorizations/${encodeURIComponent(authorization.remote_id)}`, "DELETE");
      } catch (caught) {
        retainReservation = true;
        logger.warn({ kind, code: caught instanceof Error ? caught.message : "unknown" }, "Manual write-off authorization cancellation is uncertain");
        return null;
      }
      cancelledAuthorizations.push(authorization.id);
      const { error: saveError } = await admin.from("pix_automatic_authorizations").update({
        status: "cancelled", cancellation_reason: kind === "entry" ? "Baixa manual da entrada" : "Baixa manual da parcela", updated_at: new Date().toISOString(),
      }).eq("id", authorization.id).eq("remote_id", authorization.remote_id).in("status", ["created", "active"]);
      if (saveError) {
        retainReservation = true;
        return null;
      }
    }
    const { error: invalidateError } = await admin.rpc("invalidate_manual_payment_pix", { p_reservation_id: reservationId });
    if (invalidateError) {
      retainReservation = true;
      return null;
    }
    ready = true;
    return reservationId;
  } catch (caught) {
    if (cancelledCharges.length || cancelledAuthorizations.length) retainReservation = true;
    logger.warn({ kind, code: caught instanceof Error ? caught.message : "unknown" }, "Manual write-off Pix cancellation failed");
    return null;
  } finally {
    if (!ready) {
      await persistConfirmedCancellations();
      if (!retainReservation) {
        try { await admin.rpc("release_sale_payment_creation", { p_reservation_id: reservationId }); }
        catch { logger.warn({ kind }, "Manual write-off reservation release failed"); }
      }
    }
  }
}

export async function releaseManualWriteoff(reservationId: string) {
  const admin = createSupabaseAdminClient();
  if (admin) await admin.rpc("release_sale_payment_creation", { p_reservation_id: reservationId });
}
