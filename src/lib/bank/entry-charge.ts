import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { BankError, cancelOpenCharge, createCardCharge, createPixCharge, getBankConfig } from "@/lib/bank/asaas";
import { cancelOpenAuthorization } from "@/lib/bank/pix-automatic";
import { logger } from "@/lib/logger";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export type EntryChargeResult = "created" | "active" | "uncertain" | "not_needed" | "not_configured" | "failed" | "store_document";
/** How the entry reaches CredCompras: customer Pix, customer credit card (Asaas link), or cash at the store
 * followed by a Pix paid by the store itself. */
export type EntryMethod = "customer_pix" | "card" | "store_pix";
export const ENTRY_METHODS: readonly EntryMethod[] = ["customer_pix", "card", "store_pix"];

export async function issueEntryCharge(client: SupabaseClient, saleId: string, method: EntryMethod = "customer_pix", automatic = false): Promise<EntryChargeResult> {
  if (!automatic) return performEntryCharge(client, saleId, method, false);

  let outcome: EntryChargeResult;
  try { outcome = await performEntryCharge(client, saleId, "customer_pix", true); }
  catch {
    logger.error({ saleId }, "Entry charge attempt interrupted");
    outcome = "uncertain";
  }
  if (outcome === "not_needed" || outcome === "active") return outcome;
  try {
    const admin = createSupabaseAdminClient();
    const result = await admin?.rpc("record_automatic_entry_charge", { p_sale_id: saleId, p_outcome: outcome });
    if (!result || result.error) logger.error({ saleId, code: result?.error?.code }, "Failed to record entry charge result");
  } catch {
    logger.error({ saleId }, "Failed to record entry charge result");
  }
  return outcome;
}

/**
 * Creates the CredCompras charge for a sale's entry and attaches it to the sale. The sale is read with
 * the caller's session (RLS proves store or operator access); only the server, with the service role,
 * may attach the charge, so nobody can store a payment code of their own.
 * The idempotency key changes only after a previous charge is replaced, so double submissions
 * return the same charge instead of creating two. Asking for another method cancels the open charge at
 * Asaas first; a charge already paid is never replaced.
 */
async function performEntryCharge(client: SupabaseClient, saleId: string, method: EntryMethod, automatic: boolean): Promise<EntryChargeResult> {
  const { data: sale, error: saleError } = await client.from("sales")
    .select("id, store_id, application_id, entry_cents, entry_status, entry_charge_id, entry_charge_expires_at, entry_charge_method")
    .eq("id", saleId).maybeSingle();
  if (saleError) return "failed";
  if (!sale || sale.entry_status !== "pending" || sale.entry_cents <= 0) return "not_needed";
  if (automatic && (sale.entry_charge_id || sale.entry_charge_method && sale.entry_charge_method !== "customer_pix")) {
    return sale.entry_charge_id && Date.parse(sale.entry_charge_expires_at ?? "") > Date.now() ? "active" : "not_needed";
  }
  const config = getBankConfig();
  if (!config) return "not_configured";
  const admin = createSupabaseAdminClient();
  if (!admin) return "not_configured";
  const { data: reservationData, error: reservationError } = automatic
    ? await admin.rpc("reserve_automatic_entry_payment", { p_sale_id: sale.id })
    : await admin.rpc("reserve_entry_payment", { p_sale_id: sale.id, p_method: method });
  if (reservationError) {
    logger.warn({ saleId, code: reservationError.code ?? "unknown" }, "Entry payment reservation failed");
    return "failed";
  }
  const reservation = reservationData as { active?: boolean; active_authorization?: boolean; busy?: boolean; unavailable?: boolean;
    authorization_pending?: boolean; charge_pending?: boolean;
    reservation_id?: string; entry_charge_id?: string | null; entry_charge_expires_at?: string | null; authorization_id?: string | null;
    authorization_remote_id?: string | null; authorization_status?: string | null } | null;
  if (reservation?.authorization_pending || reservation?.charge_pending) return "uncertain";
  if (reservation?.active) return "active";
  if (automatic && (reservation?.unavailable || reservation?.active_authorization)) return "not_needed";
  if (automatic && reservation?.busy) return "uncertain";
  if (!reservation?.reservation_id || reservation.busy || reservation.unavailable || reservation.active_authorization) return "failed";
  const reservationId = reservation.reservation_id;
  const releaseReservation = () => admin.rpc("release_sale_payment_creation", { p_reservation_id: reservationId });

  let attached = false;
  try {
    const { data: application, error: applicationError } = await client.from("applications").select("customer_id, protocol").eq("id", sale.application_id).maybeSingle();
    if (applicationError || !application) return "failed";
    const { data: customer, error: customerError } = await client.from("customers").select("full_name, cpf, email").eq("id", application.customer_id).maybeSingle();
    if (customerError || !customer) return "failed";
    // Cash at the store: the store pays the entry by Pix, so the payer is the store's own document.
    let payer = { name: customer.full_name as string, email: customer.email as string | undefined, document: customer.cpf as string };
    if (method === "store_pix") {
      const { data: store, error: storeError } = await admin.from("stores").select("legal_name, name, cnpj, owner_cpf, person_type, email").eq("id", sale.store_id).maybeSingle();
      const document = store?.person_type === "pf" ? store?.owner_cpf : store?.cnpj;
      if (storeError || !store || !document) return "store_document";
      payer = { name: store.legal_name ?? store.name, email: store.email ?? undefined, document };
    }
    // An open Pix Automático QR could also pay the entry: cancel it before another method.
    if (!automatic && !(await cancelOpenAuthorization(sale.id))) return "failed";
    const previousChargeId = automatic ? null : reservation.entry_charge_id ?? sale.entry_charge_id;
    if (previousChargeId) {
      // Local expiry does not prove Asaas has closed the charge; verify/cancel remotely before releasing it.
      if (!(await cancelOpenCharge(config, previousChargeId))) return "failed";
      const { error } = await admin.rpc("release_entry_charge", { p_sale_id: sale.id, p_charge_id: previousChargeId });
      if (error) { logger.error({ code: error.code, saleId }, "Failed to release entry charge"); return "failed"; }
    }
    const previous = previousChargeId ? String(previousChargeId).replace(/[^A-Za-z0-9]/g, "").slice(-12) : "inicial";
    const input = {
      amountCents: sale.entry_cents, previousChargeId: previousChargeId ?? undefined,
      description: `Entrada ${application.protocol} - CredCompras${method === "store_pix" ? " (paga pela loja)" : ""}`,
      externalReference: `entry:${sale.id}`,
      expiresInSeconds: 86_400,
      payer,
      storePaysEntry: method === "store_pix",
      idempotencyKey: `entrada-${sale.id}-${method}-${previous}`,
      initialEntryOnly: automatic,
    };
    const charge = method === "card" ? await createCardCharge(config, input) : await createPixCharge(config, input);
    const code = method === "card" ? charge.invoiceUrl : charge.copyPaste;
    if (!charge.id || !code) return "failed";
    const { error } = await admin.rpc("attach_reserved_entry_charge", {
      p_sale_id: sale.id, p_reservation_id: reservationId,
      p_charge_id: charge.id,
      p_copy_paste: code,
      p_expires_at: charge.expiresAt,
      p_method: method,
    });
    if (error) {
      if (error.code === "22023") {
        const { data: current } = await client.from("sales").select("entry_charge_id, entry_charge_expires_at").eq("id", sale.id).maybeSingle();
        if (current?.entry_charge_id && current.entry_charge_expires_at && new Date(current.entry_charge_expires_at).getTime() > Date.now()) return "active";
      }
      logger.error({ code: error.code, saleId }, "Failed to attach entry charge");
      return "uncertain";
    }
    attached = true;
    return "created";
  } catch (caught) {
    logger.warn({ saleId, method, code: caught instanceof BankError ? caught.code : "unknown" }, "Entry charge creation failed");
    return caught instanceof BankError && !caught.ambiguous ? "failed" : "uncertain";
  } finally {
    if (!attached) await releaseReservation();
  }
}

export async function retryPendingEntryCharges(admin: SupabaseClient) {
  const { data, error } = await admin.rpc("automatic_entry_charges_to_issue");
  if (error) {
    logger.error({ code: error.code }, "Failed to load entry charge queue");
    return { attempted: 0, ready: 0, failed: 1 };
  }
  let ready = 0, failed = 0;
  const entries = (data ?? []) as { sale_id: string }[];
  await Promise.all(entries.map(async ({ sale_id }) => {
    const outcome = await issueEntryCharge(admin, sale_id, "customer_pix", true);
    if (outcome === "created" || outcome === "active") ready++;
    else if (outcome !== "not_needed") failed++;
  }));
  return { attempted: entries.length, ready, failed };
}
