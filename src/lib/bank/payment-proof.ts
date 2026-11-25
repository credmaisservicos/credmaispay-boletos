import "server-only";
import { asaasRequest, getPixAutomaticAuthorization } from "@/lib/bank/asaas-api";
import { cancelOpenCharge, getBankConfig } from "@/lib/bank/asaas";
import { customerRpc } from "@/lib/customer/session";
import { logger } from "@/lib/logger";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

type Snapshot = {
  charge_ids?: unknown;
  authorizations?: unknown;
};
type Authorization = { id: string; remote_id: string; environment: "sandbox" | "production" };
const reservationPattern = /^[0-9a-f-]{36}$/i;
const chargePattern = /^asaas:(sandbox|production):pay_[A-Za-z0-9_-]{1,80}$/;
const authorizationPattern = /^[A-Za-z0-9_-]{1,120}$/;
const terminalAuthorization = ["CANCELLED", "EXPIRED", "REFUSED"];

async function cancelAuthorization(config: NonNullable<ReturnType<typeof getBankConfig>>, authorization: Authorization) {
  if (authorization.environment !== config.environment) return false;
  const current = await getPixAutomaticAuthorization(config, authorization.remote_id);
  if (terminalAuthorization.includes(current.status)) return true;
  if (current.status !== "ACTIVE" && current.status !== "CREATED") return false;
  await asaasRequest(config, `/pix/automatic/authorizations/${encodeURIComponent(authorization.remote_id)}`, "DELETE");
  return terminalAuthorization.includes((await getPixAutomaticAuthorization(config, authorization.remote_id)).status);
}

/** Cancel every tracked sale charge before an idempotent proof request becomes visible to operators. */
export async function prepareCustomerPaymentProof(token: string, saleId: string, message: string) {
  const admin = createSupabaseAdminClient();
  if (!admin) return "payment_busy";
  const reserved = await customerRpc<{ reservation_id?: string; busy?: boolean; error?: string }>("reserve_customer_payment_proof", {
    p_token: token, p_sale_id: saleId,
  });
  if (reserved?.error) return reserved.error;
  if (!reserved?.reservation_id || !reservationPattern.test(reserved.reservation_id)) return "payment_busy";
  if (reserved.busy) return "payment_busy";

  const reservationId = reserved.reservation_id;
  let completed = false;
  let retainReservation = false;
  let cancellationUncertain = false;
  const cancelledCharges: string[] = [];
  const cancelledAuthorizations: string[] = [];
  try {
    const { data, error } = await admin.rpc("customer_payment_proof_snapshot", { p_reservation_id: reservationId });
    if (error || !data || typeof data !== "object") return "payment_busy";
    const snapshot = data as Snapshot;
    if (!Array.isArray(snapshot.charge_ids) || !snapshot.charge_ids.every((value) => typeof value === "string" && chargePattern.test(value))
      || !Array.isArray(snapshot.authorizations) || !snapshot.authorizations.every((value) => {
        if (!value || typeof value !== "object") return false;
        const auth = value as Record<string, unknown>;
        return typeof auth.id === "string" && reservationPattern.test(auth.id) && typeof auth.remote_id === "string"
          && authorizationPattern.test(auth.remote_id) && (auth.environment === "sandbox" || auth.environment === "production");
      })) return "payment_busy";

    const chargeIds = snapshot.charge_ids as string[];
    const authorizations = snapshot.authorizations as Authorization[];
    const config = chargeIds.length || authorizations.length ? getBankConfig() : null;
    if ((chargeIds.length || authorizations.length) && !config) return "payment_busy";

    let failed = false;
    let cursor = 0;
    await Promise.all(Array.from({ length: Math.min(4, chargeIds.length) }, async () => {
      while (cursor < chargeIds.length) {
        const chargeId = chargeIds[cursor++];
        if (chargeId.split(":")[1] !== config?.environment) { failed = true; continue; }
        try {
          if (await cancelOpenCharge(config!, chargeId)) cancelledCharges.push(chargeId);
          else failed = true;
        } catch (caught) {
          failed = true;
          cancellationUncertain = true;
          logger.warn({ code: caught instanceof Error ? caught.message : "unknown" }, "Customer payment proof charge cancellation failed");
        }
      }
    }));
    for (const authorization of authorizations) {
      try {
        if (await cancelAuthorization(config!, authorization)) cancelledAuthorizations.push(authorization.id);
        else failed = true;
      } catch (caught) {
        failed = true;
        cancellationUncertain = true;
        logger.warn({ code: caught instanceof Error ? caught.message : "unknown" }, "Customer payment proof authorization cancellation failed");
      }
    }
    if (failed) {
      if (cancellationUncertain) retainReservation = true;
      if (cancelledCharges.length || cancelledAuthorizations.length) {
        try {
          const { error } = await admin.rpc("reconcile_customer_payment_proof_cancellations", {
            p_reservation_id: reservationId,
            p_charge_ids: cancelledCharges,
            p_authorization_ids: cancelledAuthorizations,
          });
          if (error) {
            retainReservation = true;
            logger.error({ code: error.code }, "Customer payment proof partial cancellation reconciliation failed");
          }
        } catch (caught) {
          retainReservation = true;
          logger.error({ code: caught instanceof Error ? caught.message : "unknown" }, "Customer payment proof partial cancellation reconciliation failed");
        }
      }
      return "payment_busy";
    }

    const { data: result, error: completeError } = await admin.rpc("complete_customer_payment_proof", {
      p_reservation_id: reservationId, p_message: message, p_charge_ids: chargeIds, p_authorizations: authorizations,
    });
    const requestId = (result as { request_id?: unknown } | null)?.request_id;
    if (completeError || typeof requestId !== "string" || !reservationPattern.test(requestId)) {
      retainReservation = cancelledCharges.length > 0 || cancelledAuthorizations.length > 0;
      if (retainReservation) {
        try {
          const { error } = await admin.rpc("reconcile_customer_payment_proof_cancellations", {
            p_reservation_id: reservationId,
            p_charge_ids: cancelledCharges,
            p_authorization_ids: cancelledAuthorizations,
          });
          if (error) logger.error({ code: error.code }, "Customer payment proof completion reconciliation failed");
        } catch (caught) {
          logger.error({ code: caught instanceof Error ? caught.message : "unknown" }, "Customer payment proof completion reconciliation failed");
        }
      }
      return "payment_busy";
    }
    completed = true;
    return requestId;
  } catch (caught) {
    if (cancelledCharges.length || cancelledAuthorizations.length) retainReservation = true;
    logger.warn({ code: caught instanceof Error ? caught.message : "unknown" }, "Customer payment proof could not be completed");
    return "payment_busy";
  } finally {
    if (!completed && !retainReservation) {
      try {
        const { error } = await admin.rpc("release_sale_payment_creation", { p_reservation_id: reservationId });
        if (error) logger.error({ code: error.code }, "Customer payment proof reservation release failed");
      } catch (caught) {
        logger.error({ code: caught instanceof Error ? caught.message : "unknown" }, "Customer payment proof reservation release failed");
      }
    }
  }
}
