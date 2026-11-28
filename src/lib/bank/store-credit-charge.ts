import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createPixCharge, getBankConfig } from "@/lib/bank/asaas";
import { logger } from "@/lib/logger";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

/**
 * Pix for a top-up of the store consultation balance. The top-up row is created and read with the caller's session
 * (the database checks the role); only the server attaches the charge, with the service role. The bank webhook
 * credits the balance once (record_provider_payment).
 */
export async function issueStoreCreditTopupCharge(client: SupabaseClient, amountCents: number): Promise<"created" | "not_configured" | "invalid" | "failed"> {
  const config = getBankConfig();
  if (!config) return "not_configured";
  const { data: topupId, error } = await client.rpc("create_store_credit_topup", { p_amount_cents: amountCents });
  if (error || typeof topupId !== "string") return error?.code === "22023" ? "invalid" : "failed";
  const { data: topup } = await client.from("store_credit_topups").select("id, store_id, amount_cents, pix_copy_paste, charge_expires_at").eq("id", topupId).maybeSingle();
  if (!topup) return "failed";
  if (topup.pix_copy_paste && topup.charge_expires_at && Date.parse(topup.charge_expires_at) > Date.now()) return "created";
  const admin = createSupabaseAdminClient();
  if (!admin) return "not_configured";
  const { data: store } = await client.from("stores").select("name, legal_name, cnpj, owner_cpf, email").eq("id", topup.store_id).maybeSingle();
  const cnpj = String(store?.cnpj || store?.owner_cpf || "").toUpperCase().replace(/[^0-9A-Z]/g, "");
  try {
    const charge = await createPixCharge(config, {
      amountCents: Number(topup.amount_cents),
      description: `Recarga de consultas de credito - ${store?.name ?? "loja"}`,
      externalReference: `topup:${topup.id}`,
      expiresInSeconds: 86_400,
      payer: store && [11, 14].includes(cnpj.length) ? { name: store.legal_name || store.name, document: cnpj, ...(store.email ? { email: store.email } : {}) } : undefined,
      idempotencyKey: `recarga-${topup.id}`,
    });
    if (!charge.id || !charge.copyPaste) return "failed";
    const { error: attachError } = await admin.rpc("attach_store_credit_topup_charge", {
      p_topup_id: topup.id, p_charge_id: charge.id, p_copy_paste: charge.copyPaste, p_expires_at: charge.expiresAt,
    });
    if (attachError) { logger.error({ code: attachError.code, topup: topup.id }, "Failed to attach top-up charge"); return "failed"; }
    return "created";
  } catch (caught) {
    logger.warn({ topup: topup.id, code: caught instanceof Error ? caught.message : "unknown" }, "Top-up charge creation failed");
    return "failed";
  }
}
