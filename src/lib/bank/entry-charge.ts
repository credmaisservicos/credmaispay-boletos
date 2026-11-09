import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createPixCharge, getBankConfig } from "@/lib/bank/asaas";
import { logger } from "@/lib/logger";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export type EntryChargeResult = "created" | "active" | "not_needed" | "not_configured" | "failed";

/**
 * Creates the CredMaisPay Pix charge for a sale's entry and attaches it to the sale. The sale is read with
 * the caller's session (RLS proves store or operator access); only the server, with the service role,
 * may attach the charge, so nobody can store a Pix code of their own.
 * The idempotency key changes only after a previous charge is replaced, so double submissions
 * return the same charge instead of creating two.
 */
export async function issueEntryCharge(client: SupabaseClient, saleId: string): Promise<EntryChargeResult> {
  const config = getBankConfig();
  if (!config) return "not_configured";
  const { data: sale } = await client.from("sales")
    .select("id, application_id, entry_cents, entry_status, entry_charge_id, entry_charge_expires_at")
    .eq("id", saleId).maybeSingle();
  if (!sale || sale.entry_status !== "pending" || sale.entry_cents <= 0) return "not_needed";
  if (sale.entry_charge_id && sale.entry_charge_expires_at && new Date(sale.entry_charge_expires_at).getTime() > Date.now()) return "active";

  const { data: application } = await client.from("applications").select("customer_id, protocol").eq("id", sale.application_id).maybeSingle();
  const { data: customer } = application
    ? await client.from("customers").select("full_name, cpf, email").eq("id", application.customer_id).maybeSingle()
    : { data: null };
  if (!application || !customer) return "failed";

  const previous = sale.entry_charge_id ? String(sale.entry_charge_id).replace(/[^A-Za-z0-9]/g, "").slice(-12) : "inicial";
  try {
    const charge = await createPixCharge(config, {
      amountCents: sale.entry_cents, previousChargeId: sale.entry_charge_id ?? undefined,
      description: `Entrada ${application.protocol} - CredMaisPay`,
      externalReference: `entry:${sale.id}`,
      expiresInSeconds: 86_400,
      payer: { name: customer.full_name, email: customer.email, document: customer.cpf },
      idempotencyKey: `entrada-${sale.id}-${previous}`,
    });
    if (!charge.id || !charge.copyPaste) return "failed";
    const admin = createSupabaseAdminClient();
    if (!admin) return "not_configured";
    const { error } = await admin.rpc("attach_entry_charge", {
      p_sale_id: sale.id,
      p_charge_id: charge.id,
      p_copy_paste: charge.copyPaste,
      p_expires_at: charge.expiresAt,
    });
    if (error) {
      if (error.code === "22023") {
        const { data: current } = await client.from("sales").select("entry_charge_id, entry_charge_expires_at").eq("id", sale.id).maybeSingle();
        if (current?.entry_charge_id && current.entry_charge_expires_at && new Date(current.entry_charge_expires_at).getTime() > Date.now()) return "active";
      }
      logger.error({ code: error.code, saleId }, "Failed to attach entry charge");
      return "failed";
    }
    return "created";
  } catch (caught) {
    logger.warn({ saleId, code: caught instanceof Error ? caught.message : "unknown" }, "Entry charge creation failed");
    return "failed";
  }
}
