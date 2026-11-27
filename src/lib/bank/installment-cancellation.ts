import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cancelOpenCharge, getBankConfig } from "@/lib/bank/asaas";
import { asaasRequest, type BankConfig } from "@/lib/bank/asaas-api";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import type { Database } from "@/lib/supabase/database.types";

const authorizationId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const calendarDay = /^\d{4}-\d{2}-\d{2}$/;
const asObject = (value: unknown): Record<string, unknown> | null => value && typeof value === "object" && !Array.isArray(value)
  ? value as Record<string, unknown> : null;

async function terminalInstructions(config: BankConfig, chargeId: string, knownAutomatic: boolean) {
  const paymentId = chargeId.split(":")[2];
  const params = new URLSearchParams({ paymentId, limit: "100" });
  const result = await asaasRequest(config, `/pix/automatic/paymentInstructions?${params}`);
  if (result.hasMore !== false || !Array.isArray(result.data) || result.data.length > 100 || (knownAutomatic && !result.data.length)) return false;
  return result.data.every(candidate => {
    const item = asObject(candidate);
    return item?.paymentId === paymentId && typeof item.id === "string" && authorizationId.test(item.id) &&
      (item.status === "CANCELLED" || item.status === "REFUSED");
  });
}

async function authorizationHasOnlyTrackedCharges(config: BankConfig, id: string, dueOn: string, chargeIds: string[]) {
  const params = new URLSearchParams({ authorizationId: id, limit: "100" });
  const result = await asaasRequest(config, `/pix/automatic/paymentInstructions?${params}`);
  if (result.hasMore !== false || !Array.isArray(result.data) || result.data.length > 100) return false;
  return result.data.every(candidate => {
    const item = asObject(candidate);
    return asObject(item?.authorization)?.id === id && typeof item?.dueDate === "string" && calendarDay.test(item.dueDate)
      && (item.dueDate !== dueOn || (typeof item.paymentId === "string" && chargeIds.includes(`asaas:${config.environment}:${item.paymentId}`)));
  });
}

export async function cancelInstallmentCharges(client: SupabaseClient<Database>, installmentId: string) {
  const admin = createSupabaseAdminClient();
  if (!admin) return null;
  const { data, error } = await client.rpc("reserve_installment_cancellation", { p_installment_id: installmentId });
  if (error || !data || typeof data !== "object" || Array.isArray(data) || typeof data.reservation_id !== "string"
    || !Array.isArray(data.charge_ids) || !Array.isArray(data.automatic_charge_ids) || data.authorization === undefined) return null;
  const config = getBankConfig();
  const chargeIds = data.charge_ids;
  const recurringIds = data.automatic_charge_ids;
  if (!chargeIds.every((id): id is string => typeof id === "string" && /^asaas:(sandbox|production):pay_[A-Za-z0-9_-]{1,80}$/.test(id)
    && id.split(":")[1] === config?.environment) || !recurringIds.every(id => typeof id === "string" && chargeIds.includes(id))) return null;
  const authorization = asObject(data.authorization);
  if (data.authorization !== null) {
    if (!config || !authorization || authorization.environment !== config.environment || typeof authorization.id !== "string"
      || !authorizationId.test(authorization.id) || typeof authorization.customer !== "string"
      || typeof authorization.due_on !== "string" || !calendarDay.test(authorization.due_on)) return null;
    const remote = await asaasRequest(config, `/pix/automatic/authorizations/${authorization.id}`);
    if (remote.id !== authorization.id || remote.customerId !== authorization.customer || remote.paymentCreationMode !== "MANUAL"
      || !await authorizationHasOnlyTrackedCharges(config, authorization.id, authorization.due_on, chargeIds)) return null;
  }
  if (config) {
    const recurring = new Set(recurringIds);
    const checks = authorization ? chargeIds : chargeIds.filter(id => recurring.has(id));
    for (const chargeId of checks) if (!(await terminalInstructions(config, chargeId, recurring.has(chargeId)))) return null;
    for (const chargeId of chargeIds) if (!(await cancelOpenCharge(config, chargeId))) return null;
    for (const chargeId of checks) if (!(await terminalInstructions(config, chargeId, recurring.has(chargeId)))) return null;
  }
  const { error: verificationError } = await admin.rpc("verify_installment_cancellation", {
    p_reservation_id: data.reservation_id, p_charge_ids: chargeIds,
  });
  return verificationError ? null : data.reservation_id;
}
