import "server-only";
import { cancelOpenCharge, getBankConfig, internalChargeId, type BankConfig } from "@/lib/bank/asaas";
import { asaasRequest } from "@/lib/bank/asaas-api";
import { logger } from "@/lib/logger";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

type Admin = NonNullable<ReturnType<typeof createSupabaseAdminClient>>;
type ActiveCharge = {
  id: string;
  environment: string;
  target_reference: string;
  remote_id: string | null;
  state: string;
  result: Record<string, unknown> | null;
};
type ActiveAuthorization = { id: string; environment: string; remote_id: string | null; status: string };

/**
 * Cancel and verify every tracked Asaas charge tied to this sale before the local sale is cancelled.
 * The database guard serializes this with charge creation and rejects cancellation while any operation
 * remains creating, created, or uncertain.
 */
export async function cancelTrackedSaleCharges(admin: Admin, config: BankConfig | null, saleId: string, requestId: string | null = null) {
  const { error: reserveError } = await admin.rpc("reserve_sale_cancellation", { p_sale_id: saleId, p_request_id: requestId });
  if (reserveError) throw new Error("sale_cancellation_reservation_failed");
  let readyToFinalize = false;
  try {
    const { data: sale, error: saleError } = await admin.from("sales").select("id,status").eq("id", saleId).maybeSingle();
    if (saleError || !sale) throw new Error("sale_payment_lookup_failed");
    if (sale.status !== "active") throw new Error("sale_not_active");

    const [installmentsResult, agreementsResult] = await Promise.all([
      admin.from("installments").select("id").eq("sale_id", saleId),
      admin.from("agreements").select("id").eq("sale_id", saleId),
    ]);
    if (installmentsResult.error || agreementsResult.error) throw new Error("sale_payment_lookup_failed");
    const installmentIds = (installmentsResult.data ?? []).map((row) => row.id);
    const agreementIds = (agreementsResult.data ?? []).map((row) => row.id);
    let agreementInstallmentIds: string[] = [];
    if (agreementIds.length) {
      const { data, error } = await admin.from("agreement_installments").select("id").in("agreement_id", agreementIds);
      if (error) throw new Error("sale_payment_lookup_failed");
      agreementInstallmentIds = (data ?? []).map((row) => row.id);
    }

    const targets = [
      `entry:${saleId}`, `payoff:${saleId}`, `bundle:${saleId}`,
      ...installmentIds.map((id) => `installment:${id}`),
      ...agreementInstallmentIds.map((id) => `agreement_installment:${id}`),
    ];
    const [operationResult, authorizationResult] = await Promise.all([
      admin.from("asaas_operations").select("id,environment,target_reference,remote_id,state,result")
        .eq("kind", "charge").in("target_reference", targets).in("state", ["creating", "created", "uncertain"]),
      admin.from("pix_automatic_authorizations").select("id,environment,remote_id,status").eq("sale_id", saleId).in("status", ["created", "active"]),
    ]);
    if (operationResult.error || authorizationResult.error) throw new Error("sale_payment_lookup_failed");
    const operations = (operationResult.data ?? []) as ActiveCharge[];
    const authorizations = (authorizationResult.data ?? []) as ActiveAuthorization[];
    if (!operations.length && !authorizations.length) { readyToFinalize = true; return; }
    if (!config) throw new Error("asaas_not_configured");

    operations.sort((left, right) => left.target_reference.localeCompare(right.target_reference) || left.id.localeCompare(right.id));
    for (const operation of operations) {
      if (operation.environment !== config.environment) throw new Error("asaas_environment_mismatch");
      if (!operation.remote_id) throw new Error("charge_reconciliation_required");
      const chargeId = internalChargeId(operation.remote_id, config.environment);
      if (!(await cancelOpenCharge(config, chargeId))) throw new Error("charge_not_confirmed_cancelled");

      const timestamp = new Date().toISOString();
      const { data: closed, error: closeError } = await admin.from("asaas_operations").update({
        state: "closed",
        result: { ...(operation.result ?? {}), sale_cancellation_confirmed_at: timestamp },
        updated_at: timestamp,
      }).eq("id", operation.id).eq("state", operation.state).eq("remote_id", operation.remote_id).select("id").maybeSingle();
      if (closeError || !closed) throw new Error("charge_state_update_failed");
    }
    for (const authorization of authorizations) {
      if (authorization.environment !== config.environment) throw new Error("asaas_environment_mismatch");
      if (!authorization.remote_id) throw new Error("authorization_reconciliation_required");
      await asaasRequest(config, `/pix/automatic/authorizations/${encodeURIComponent(authorization.remote_id)}`, "DELETE");
      const { data: cancelled, error: cancelError } = await admin.from("pix_automatic_authorizations").update({
        status: "cancelled", cancellation_reason: "Venda cancelada", updated_at: new Date().toISOString(),
      }).eq("id", authorization.id).eq("remote_id", authorization.remote_id).eq("status", authorization.status).select("id").maybeSingle();
      if (cancelError || !cancelled) throw new Error("authorization_state_update_failed");
    }
    readyToFinalize = true;
  } catch (caught) {
    const code = caught instanceof Error && /^[a-z_]+$/.test(caught.message) ? caught.message : "provider_or_database_error";
    logger.warn({ saleId, code }, "Sale cancellation payment cleanup failed");
    throw caught;
  } finally {
    if (!readyToFinalize) {
      try {
        const { error } = await admin.rpc("release_sale_cancellation", { p_sale_id: saleId });
        if (error) logger.warn({ saleId, code: error.code ?? "unknown" }, "Sale cancellation reservation release failed");
      } catch { logger.warn({ saleId }, "Sale cancellation reservation release failed"); }
    }
  }
}

export async function cancelSaleCharges(saleId: string, requestId: string | null = null) {
  const admin = createSupabaseAdminClient();
  if (!admin) throw new Error("database_unavailable");
  return cancelTrackedSaleCharges(admin, getBankConfig(), saleId, requestId);
}

export async function releaseSaleCancellation(saleId: string) {
  const admin = createSupabaseAdminClient();
  if (!admin) return;
  const { error } = await admin.rpc("release_sale_cancellation", { p_sale_id: saleId });
  if (error) throw new Error("sale_cancellation_release_failed");
}
