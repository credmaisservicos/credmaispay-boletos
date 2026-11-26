import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { amountToCents, asaasRequest, getBankConfig, paymentData, type BankConfig } from "@/lib/bank/asaas-api";
import { logger } from "@/lib/logger";

type Operation = { id: string; creator: string; environment: string; external_reference: string;
  customer_id: string | null; billing_type: string; amount_cents: number | string };
export type RecoveryMode = "inspect" | "confirm_absent" | "link";

export async function reconcileUncertainCharge(
  admin: SupabaseClient, config: BankConfig, operation: Operation, mode: RecoveryMode | "automatic", actor: string | null,
) {
  if (operation.environment !== config.environment) return { status: "unavailable" } as const;
  try {
    const page = await asaasRequest(config, `/payments?externalReference=${encodeURIComponent(operation.external_reference)}&limit=100`);
    if (page.hasMore !== false || !Array.isArray(page.data) || page.data.length > 1
      || (page.totalCount !== undefined && page.totalCount !== page.data.length)) return { status: "unavailable" } as const;
    let remoteId: string | null = null;
    if (page.data.length === 1) {
      const payment = paymentData(page.data[0]);
      if (!operation.customer_id || payment.customer !== operation.customer_id || payment.externalReference !== operation.external_reference
        || payment.billingType !== operation.billing_type || amountToCents(payment.originalValue ?? payment.value, "reais") !== Number(operation.amount_cents)) {
        return { status: "unavailable" } as const;
      }
      remoteId = payment.id;
    }
    if (remoteId && (mode === "inspect" || mode === "confirm_absent")) return { status: "found", chargeId: remoteId } as const;
    if (!remoteId && (mode === "inspect" || mode === "link")) return { status: "absent" } as const;
    const { error, data } = await admin.rpc("reconcile_uncertain_asaas_charge", {
      p_operation: operation.id, p_creator: operation.creator, p_environment: config.environment, p_remote_id: remoteId, p_actor: actor,
    });
    if (error) throw new Error(error.code);
    return { status: data as "checked" | "waiting" | "changed" | "rejected" | "linked" };
  } catch (error) {
    logger.warn({ operation: operation.id, code: error instanceof Error ? error.message : "unknown" }, "Uncertain Asaas charge lookup incomplete");
    return { status: "unavailable" } as const;
  }
}

export async function recoverUncertainCharges(admin: SupabaseClient) {
  const config = getBankConfig();
  if (!config) return { linked: 0, rejected: 0, failed: 0 };
  const { data, error } = await admin.rpc("due_uncertain_asaas_charges", { p_environment: config.environment });
  const summary = { linked: 0, rejected: 0, failed: error ? 1 : 0 };
  for (const operation of (data ?? []) as Operation[]) {
    const { status } = await reconcileUncertainCharge(admin, config, operation, "automatic", null);
    if (status === "linked" || status === "rejected") summary[status]++;
    if (status === "unavailable") summary.failed++;
  }
  return summary;
}
