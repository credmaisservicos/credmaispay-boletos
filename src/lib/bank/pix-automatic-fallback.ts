import "server-only";
import { amountToCents, asaasRequest, BankError, getPayment, type BankConfig } from "@/lib/bank/asaas-api";
import type { createSupabaseAdminClient } from "@/lib/supabase/admin";

export const PIX_INSTRUCTION_REFUSED = "PIX_AUTOMATIC_RECURRING_PAYMENT_INSTRUCTION_REFUSED";
const remoteIdPattern = /^[A-Za-z0-9_-]{1,120}$/;
const paymentIdPattern = /^pay_[A-Za-z0-9_-]{1,80}$/;
const asObject = (value: unknown) => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;

/** Publish the provider QR of the same charge once there is no live recurring instruction. */
export async function publishAutomaticPixFallback(admin: NonNullable<ReturnType<typeof createSupabaseAdminClient>>, config: BankConfig, type: string, remoteId: string) {
  let paymentId = remoteId;
  if (type === PIX_INSTRUCTION_REFUSED) {
    if (!remoteIdPattern.test(remoteId)) return "observed";
    const instruction = await asaasRequest(config, `/pix/automatic/paymentInstructions/${remoteId}`);
    if (instruction.id !== remoteId || instruction.status !== "REFUSED" || typeof instruction.paymentId !== "string") return "observed";
    paymentId = instruction.paymentId;
  }
  if (!paymentIdPattern.test(paymentId)) return "observed";
  const { data: operation, error } = await admin.from("asaas_operations")
    .select("id,operation_key,target_reference,billing_type,amount_cents,customer_id,external_reference")
    .eq("environment", config.environment).eq("kind", "charge").eq("state", "created").eq("remote_id", paymentId).maybeSingle();
  if (error) throw error;
  if (!operation?.target_reference.startsWith("installment:") || operation.billing_type !== "PIX" ||
    operation.operation_key.split(":")[0] !== `pix-automatico-${operation.target_reference.split(":")[1]}`) return "observed";

  const payment = await getPayment(config, paymentId);
  if (payment.status !== "OVERDUE") return "awaiting_overdue";
  const amount = amountToCents(payment.value, "reais");
  if (payment.id !== paymentId || payment.deleted || payment.customer !== operation.customer_id ||
    payment.externalReference !== operation.external_reference || payment.billingType !== "PIX" ||
    amountToCents(payment.originalValue ?? payment.value, "reais") !== Number(operation.amount_cents) || amount < Number(operation.amount_cents)) return "payment_mismatch";

  const params = new URLSearchParams({ paymentId, limit: "100" });
  const list = await asaasRequest(config, `/pix/automatic/paymentInstructions?${params}`);
  if (list.hasMore !== false || !Array.isArray(list.data) || list.data.length > 100) return "instructions_unconfirmed";
  const instructions = list.data.map(asObject);
  if (instructions.some(item => item?.paymentId !== paymentId || !["REFUSED", "CANCELLED"].includes(String(item?.status)))) return "instructions_unconfirmed";
  const refused = instructions.find(item => item?.status === "REFUSED" && (type !== PIX_INSTRUCTION_REFUSED || item?.id === remoteId));
  const authorizationId = asObject(refused?.authorization)?.id;
  if (typeof authorizationId !== "string" || !remoteIdPattern.test(authorizationId) ||
    typeof refused?.id !== "string" || !remoteIdPattern.test(refused.id)) return "instructions_unconfirmed";

  const qr = await asaasRequest(config, `/payments/${paymentId}/pixQrCode`).catch(error => {
    if (error instanceof BankError && [400, 404, 422].includes(error.status)) return null;
    throw error;
  });
  const expiration = typeof qr?.expirationDate === "string" ? qr.expirationDate.replace(" ", "T") : "";
  const expiresAt = Date.parse(/(?:Z|[+-]\d{2}:?\d{2})$/.test(expiration) ? expiration : `${expiration}-03:00`);
  if (!Number.isFinite(expiresAt) || expiresAt <= Date.now() || typeof qr?.payload !== "string" || !qr.payload || qr.payload.length > 1_000) return "pix_unavailable";

  const { data, error: attachError } = await admin.rpc("attach_automatic_pix_fallback", {
    p_operation: operation.id, p_authorization: authorizationId, p_instruction: refused.id,
    p_remote_id: paymentId, p_amount_cents: amount, p_code: qr.payload, p_expiry: new Date(expiresAt).toISOString(),
  });
  if (attachError) throw attachError;
  return data ?? "pix_unavailable";
}
