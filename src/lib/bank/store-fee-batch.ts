import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cancelOpenCharge, createPixCharge, getBankConfig } from "@/lib/bank/asaas";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export type GroupedFeePayment = {
  id: string;
  state: "reserved" | "issued" | "closed" | "paid";
  amount_cents: number;
  fee_count: number;
  copy_paste: string | null;
  expires_at: string | null;
};

type PaymentResult = "ready" | "closed" | "paid" | "unavailable" | "pending" | "invalid";
type PaymentContext = GroupedFeePayment & { charge_id: string | null };

export async function issueGroupedFeePayment(client: SupabaseClient, selection: string[] | string): Promise<PaymentResult> {
  const config = getBankConfig();
  const admin = createSupabaseAdminClient();
  if (!config || !admin) return "unavailable";
  const response = Array.isArray(selection)
    ? await client.rpc("reserve_store_fee_batch", { p_fee_ids: selection })
    : await client.rpc("store_fee_batch_payment_context", { p_id: selection });
  const batch = response.data as GroupedFeePayment | null;
  if (response.error || !batch) return "invalid";
  if (batch.state === "paid" || batch.state === "closed") return batch.state;
  if (batch.copy_paste) return "ready";
  if (batch.state === "issued") return "pending";

  try {
    const charge = await createPixCharge(config, {
      amountCents: batch.amount_cents,
      description: "Mensalidades CredCompras da rede",
      externalReference: "fee_batch:" + batch.id,
      expiresInSeconds: 3 * 86_400,
      idempotencyKey: "mensalidades-rede-" + batch.id,
    });
    const attached = await admin.rpc("attach_store_fee_batch_pix", {
      p_id: batch.id, p_charge: charge.id, p_copy_paste: charge.copyPaste, p_expires_at: charge.expiresAt,
    });
    return attached.error ? "pending" : attached.data?.state === "paid" ? "paid" : "ready";
  } catch {
    // The operation may already exist at Asaas. Keep the reservation for recovery.
    return "pending";
  }
}

export async function closeGroupedFeePayment(client: SupabaseClient, id: string, actor: string): Promise<PaymentResult> {
  const admin = createSupabaseAdminClient();
  if (!admin) return "unavailable";
  const response = await client.rpc("store_fee_batch_payment_context", { p_id: id });
  const batch = response.data as PaymentContext | null;
  if (response.error || !batch) return "invalid";
  if (batch.state === "paid" || batch.state === "closed") return batch.state;
  try {
    if (batch.charge_id) {
      const config = getBankConfig();
      if (!config) return "unavailable";
      if (!(await cancelOpenCharge(config, batch.charge_id))) return "pending";
    }
    const closed = await admin.rpc("close_store_fee_batch", { p_id: id, p_confirmed_charge: batch.charge_id, p_actor: actor });
    return closed.error || !closed.data ? "pending" : "closed";
  } catch {
    return "pending";
  }
}
