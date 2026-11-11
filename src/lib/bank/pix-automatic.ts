import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { asaasCustomerFor, cancelOpenCharge, centsToAmount, createPixCharge, getBankConfig } from "@/lib/bank/asaas";
import { asaasRequest } from "@/lib/bank/asaas-api";
import { logger } from "@/lib/logger";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export type AutomaticResult = "created" | "active" | "not_needed" | "unsupported_frequency" | "not_configured" | "failed";
const FREQUENCIES: Record<string, "MONTHLY" | "WEEKLY"> = { monthly: "MONTHLY", weekly: "WEEKLY" };

/**
 * Entry by Pix Automático: one QR that pays the entry and authorizes the debit of every installment. The sale is
 * read with the caller's session (RLS proves access); only the server creates the authorization and records it.
 * An open entry charge of another method is cancelled first, so the customer never pays the entry twice.
 */
export async function startEntryAuthorization(client: SupabaseClient, saleId: string): Promise<AutomaticResult> {
  const config = getBankConfig();
  const admin = createSupabaseAdminClient();
  if (!config || !admin) return "not_configured";
  const { data: sale } = await client.from("sales")
    .select("id, store_id, application_id, entry_cents, entry_status, entry_charge_id, entry_charge_expires_at, payment_frequency, installment_cents")
    .eq("id", saleId).maybeSingle();
  if (!sale || sale.entry_status !== "pending" || sale.entry_cents <= 0) return "not_needed";
  const frequency = FREQUENCIES[String(sale.payment_frequency)];
  if (!frequency) return "unsupported_frequency";
  const { data: live } = await admin.from("pix_automatic_authorizations").select("id, status, expires_at").eq("sale_id", sale.id).in("status", ["created", "active"]).maybeSingle();
  if (live && (live.status === "active" || (live.expires_at && Date.parse(live.expires_at) > Date.now()))) return "active";

  const [{ data: application }, { data: installments }] = await Promise.all([
    client.from("applications").select("customer_id, protocol").eq("id", sale.application_id).maybeSingle(),
    client.from("installments").select("due_on").eq("sale_id", sale.id).order("installment_number"),
  ]);
  const { data: customer } = application ? await client.from("customers").select("full_name, cpf").eq("id", application.customer_id).maybeSingle() : { data: null };
  if (!application || !customer || !installments?.length) return "failed";
  try {
    if (sale.entry_charge_id && sale.entry_charge_expires_at && Date.parse(sale.entry_charge_expires_at) > Date.now()) {
      if (!(await cancelOpenCharge(config, sale.entry_charge_id))) return "failed";
      const { error } = await admin.rpc("release_entry_charge", { p_sale_id: sale.id, p_charge_id: sale.entry_charge_id });
      if (error) return "failed";
    }
    if (live) await admin.from("pix_automatic_authorizations").update({ status: "expired", updated_at: new Date().toISOString() }).eq("id", live.id);
    const customerId = await asaasCustomerFor(config, sale.store_id, { name: customer.full_name, document: customer.cpf });
    const authorization = await asaasRequest(config, "/pix/automatic/authorizations", "POST", {
      customerId, contractId: String(application.protocol).slice(0, 35), frequency,
      startDate: installments[0].due_on, finishDate: installments[installments.length - 1].due_on,
      value: Number(centsToAmount(Number(sale.installment_cents))), description: `Parcelas ${application.protocol} - CredMaisPay`.slice(0, 140),
      immediateQrCode: { expirationSeconds: 86_400, originalValue: Number(centsToAmount(Number(sale.entry_cents))) },
    });
    const immediate = (authorization.immediateQrCode ?? {}) as { conciliationIdentifier?: string; expirationDate?: string };
    if (typeof authorization.id !== "string" || typeof authorization.payload !== "string" || !immediate.conciliationIdentifier) return "failed";
    const expires = immediate.expirationDate ? Date.parse(`${immediate.expirationDate.replace(" ", "T")}-03:00`) : Date.now() + 86_400_000;
    const { error } = await admin.from("pix_automatic_authorizations").insert({
      sale_id: sale.id, store_id: sale.store_id, environment: config.environment, remote_id: authorization.id, frequency,
      value_cents: Number(sale.installment_cents), customer_id: customerId, copy_paste: authorization.payload,
      expires_at: new Date(Number.isFinite(expires) ? expires : Date.now() + 86_400_000).toISOString(), conciliation_identifier: immediate.conciliationIdentifier,
    });
    if (error) { logger.error({ code: error.code, saleId }, "Failed to record Pix Automático authorization"); return "failed"; }
    return "created";
  } catch (caught) {
    logger.warn({ saleId, code: caught instanceof Error ? caught.message : "unknown" }, "Pix Automático authorization failed");
    return "failed";
  }
}

/** Another entry method was chosen: cancels the open (not yet paid) authorization so its QR cannot pay the entry too. */
export async function cancelOpenAuthorization(saleId: string) {
  const config = getBankConfig();
  const admin = createSupabaseAdminClient();
  if (!config || !admin) return false;
  const { data: live } = await admin.from("pix_automatic_authorizations").select("id, remote_id").eq("sale_id", saleId).eq("status", "created").maybeSingle();
  if (!live) return true;
  try { await asaasRequest(config, `/pix/automatic/authorizations/${live.remote_id}`, "DELETE"); }
  catch (caught) { logger.warn({ saleId, code: caught instanceof Error ? caught.message : "unknown" }, "Pix Automático cancellation failed"); return false; }
  const { error } = await admin.from("pix_automatic_authorizations").update({ status: "cancelled", cancellation_reason: "Outra forma de pagamento da entrada", updated_at: new Date().toISOString() }).eq("id", live.id);
  return !error;
}

/** Cancelled sale: its live authorization is cancelled at Asaas, so no further installment is debited. */
export async function cancelAuthorizationsOfCancelledSales() {
  const config = getBankConfig();
  const admin = createSupabaseAdminClient();
  if (!config || !admin) return { cancelled: 0, failed: 0 };
  const { data } = await admin.from("pix_automatic_authorizations").select("id, sale_id, remote_id, sales!inner(status)")
    .eq("environment", config.environment).in("status", ["created", "active"]).eq("sales.status", "cancelled").limit(20);
  let cancelled = 0, failed = 0;
  for (const row of data ?? []) {
    try { await asaasRequest(config, `/pix/automatic/authorizations/${row.remote_id}`, "DELETE"); }
    catch (caught) { failed++; logger.warn({ saleId: row.sale_id, code: caught instanceof Error ? caught.message : "unknown" }, "Pix Automático cancellation failed"); continue; }
    const { error } = await admin.from("pix_automatic_authorizations").update({ status: "cancelled", cancellation_reason: "Venda cancelada", updated_at: new Date().toISOString() }).eq("id", row.id);
    if (error) failed++; else cancelled++;
  }
  return { cancelled, failed };
}

/** Business days from `from` to `to` (Monday to Friday; national holidays are left to the 2-day margin). */
function businessDaysBetween(from: string, to: string) {
  let count = 0;
  for (let day = new Date(`${from}T12:00:00Z`); day.toISOString().slice(0, 10) < to; day.setUTCDate(day.getUTCDate() + 1)) {
    const weekday = day.getUTCDay();
    if (weekday !== 0 && weekday !== 6) count++;
  }
  return count;
}

/**
 * Daily: for each active authorization, creates the Pix Automático instruction of every open installment due in
 * 3 to 10 business days (Asaas accepts 2 to 10; one day of margin for holidays). Installments that already have a
 * charge are skipped; the regular settlement pays them when the debit happens.
 */
export async function issueAutomaticInstallments(today: string) {
  const config = getBankConfig();
  const admin = createSupabaseAdminClient();
  if (!config || !admin) return { created: 0, failed: 0 };
  const { data: authorizations } = await admin.from("pix_automatic_authorizations").select("sale_id, remote_id, customer_id").eq("environment", config.environment).eq("status", "active").limit(500);
  let created = 0, failed = 0;
  for (const authorization of authorizations ?? []) {
    const { data: installments } = await admin.from("installments").select("id, installment_number, amount_cents, due_on, status, provider_charge_id")
      .eq("sale_id", authorization.sale_id).not("status", "in", "(paid,cancelled)").gt("due_on", today).order("installment_number");
    const { data: sale } = await admin.from("sales").select("store_id, application_id").eq("id", authorization.sale_id).maybeSingle();
    const { data: application } = sale ? await admin.from("applications").select("protocol, customer_id").eq("id", sale.application_id).maybeSingle() : { data: null };
    const { data: customer } = application ? await admin.from("customers").select("full_name, cpf").eq("id", application.customer_id).maybeSingle() : { data: null };
    if (!customer || !application) continue;
    for (const item of installments ?? []) {
      const days = businessDaysBetween(today, item.due_on);
      if (days < 3 || days > 10) continue;
      const { data: existing } = await admin.from("asaas_operations").select("id").eq("environment", config.environment).eq("kind", "charge").eq("target_reference", `installment:${item.id}`).in("state", ["creating", "created", "uncertain"]).maybeSingle();
      if (existing) continue;
      try {
        await createPixCharge(config, {
          amountCents: Number(item.amount_cents), description: `Parcela ${item.installment_number} ${application.protocol} - CredMaisPay (Pix Automático)`,
          externalReference: `installment:${item.id}`, expiresInSeconds: 86_400, dueDate: item.due_on,
          payer: { name: customer.full_name, document: customer.cpf }, idempotencyKey: `pix-automatico-${item.id}`,
          pixAutomaticAuthorizationId: authorization.remote_id,
        });
        created++;
      } catch (caught) {
        failed++;
        logger.warn({ installment: item.id, code: caught instanceof Error ? caught.message : "unknown" }, "Pix Automático installment failed");
      }
    }
  }
  return { created, failed };
}
