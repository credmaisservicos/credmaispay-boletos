import "server-only";
import { createHash, randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { asaasCustomerFor, cancelOpenCharge, centsToAmount, createPixCharge, getBankConfig, resolveChargePayer } from "@/lib/bank/asaas";
import { asaasRequest, BankError, getPixAutomaticAuthorization } from "@/lib/bank/asaas-api";
import { logger } from "@/lib/logger";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export type AutomaticResult = "created" | "active" | "uncertain" | "not_needed" | "unsupported_frequency" | "unsupported_amounts" | "not_configured" | "failed";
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
  const { data: sale, error: saleError } = await client.from("sales")
    .select("id, store_id, application_id, entry_cents, entry_status, entry_charge_id, entry_charge_expires_at, payment_frequency, installment_cents")
    .eq("id", saleId).maybeSingle();
  if (saleError) {
    logger.warn({ saleId, code: saleError.code ?? "unknown" }, "Pix Automático sale lookup failed");
    return "failed";
  }
  if (!sale || sale.entry_status !== "pending" || sale.entry_cents <= 0) return "not_needed";
  const frequency = FREQUENCIES[String(sale.payment_frequency)];
  if (!frequency) return "unsupported_frequency";
  const [{ data: application, error: applicationError }, { data: installments, error: installmentsError }] = await Promise.all([
    client.from("applications").select("customer_id, protocol").eq("id", sale.application_id).maybeSingle(),
    client.from("installments").select("due_on, amount_cents").eq("sale_id", sale.id).order("installment_number"),
  ]);
  if (applicationError || installmentsError) {
    logger.warn({ saleId, code: applicationError?.code ?? installmentsError?.code ?? "unknown" }, "Pix Automático sale details lookup failed");
    return "failed";
  }
  const { data: customer, error: customerError } = application ? await client.from("customers").select("full_name, cpf").eq("id", application.customer_id).maybeSingle() : { data: null, error: null };
  if (customerError) {
    logger.warn({ saleId, code: customerError.code ?? "unknown" }, "Pix Automático customer lookup failed");
    return "failed";
  }
  if (!application || !customer || !installments?.length) return "failed";
  // shortcut: use regular Pix for unequal installments until variable authorizations have their own consent flow.
  if (installments.some(item => Number(item.amount_cents) !== Number(sale.installment_cents))) return "unsupported_amounts";
  const { data: reservationData, error: reservationError } = await admin.rpc("reserve_entry_payment", { p_sale_id: sale.id, p_method: "pix_auto" });
  if (reservationError) {
    logger.warn({ saleId, code: reservationError.code ?? "unknown" }, "Pix Automático entry reservation failed");
    return "failed";
  }
  const reservation = reservationData as { active?: boolean; busy?: boolean; unavailable?: boolean; reservation_id?: string;
    entry_charge_id?: string | null; entry_charge_expires_at?: string | null; authorization_id?: string | null;
    authorization_status?: string | null; authorization_pending?: boolean; charge_pending?: boolean } | null;
  if (reservation?.active) return "active";
  if (reservation?.authorization_pending || reservation?.charge_pending) return "uncertain";
  if (!reservation?.reservation_id || reservation.busy || reservation.unavailable) return "failed";
  const reservationId = reservation.reservation_id;
  let attached = false;
  let remoteAuthorizationId: string | undefined;
  try {
    const reference = `pix-auto-entry:${sale.id}`;
    const { store, payer } = await resolveChargePayer(admin, reference, { name: customer.full_name, document: customer.cpf });
    if (store !== sale.store_id) return "failed";
    const entryChargeId = reservation.entry_charge_id ?? sale.entry_charge_id;
    if (entryChargeId) {
      if (!(await cancelOpenCharge(config, entryChargeId))) return "failed";
      const { error } = await admin.rpc("release_entry_charge", { p_sale_id: sale.id, p_charge_id: entryChargeId });
      if (error) return "failed";
    }
    if (reservation.authorization_id && reservation.authorization_status === "created") {
      const { data: expired, error } = await admin.from("pix_automatic_authorizations").update({ status: "expired", updated_at: new Date().toISOString() })
        .eq("id", reservation.authorization_id).eq("status", "created").select("id").maybeSingle();
      if (error || !expired) {
        logger.warn({ saleId, code: error?.code ?? "not_updated" }, "Pix Automático stale authorization update failed");
        return "failed";
      }
    }
    const customerId = await asaasCustomerFor(config, store, payer);
    const contractId = `CM${randomUUID().replaceAll("-", "")}`;
    const request = {
      customerId, contractId, frequency,
      startDate: installments[0].due_on, finishDate: installments[installments.length - 1].due_on,
      value: Number(centsToAmount(Number(sale.installment_cents))), description: `Parc. ${application.protocol} - CredCompras`.slice(0, 35),
      immediateQrCode: { expirationSeconds: 86_400, originalValue: Number(centsToAmount(Number(sale.entry_cents))) },
    };
    const requestHash = createHash("sha256").update(JSON.stringify({ ...request, contractId: undefined })).digest("hex");
    const { data: operationData, error: operationError } = await admin.rpc("claim_asaas_operation", {
      p_store: sale.store_id, p_environment: config.environment, p_kind: "authorization", p_key: `pix-auto-${randomUUID()}`,
      p_reference: reference, p_hash: requestHash,
      p_amount: Number(sale.entry_cents), p_billing: null, p_external: contractId,
    });
    const operation = operationData as { id?: string; creator?: string; owner?: boolean; external_reference?: string } | null;
    if (operationError || !operation?.id || !operation.creator) {
      logger.warn({ saleId, code: operationError?.code ?? "claim_unavailable" }, "Pix Automático operation claim failed");
      return "failed";
    }
    if (!operation.owner) return "uncertain";
    request.contractId = operation.external_reference ?? contractId;
    try {
    const authorization = await asaasRequest(config, "/pix/automatic/authorizations", "POST", request);
    if (typeof authorization.id === "string") remoteAuthorizationId = authorization.id;
    const immediate = (authorization.immediateQrCode ?? {}) as { conciliationIdentifier?: string; expirationDate?: string };
    if (typeof authorization.id !== "string" || typeof authorization.payload !== "string" || !immediate.conciliationIdentifier) {
      throw new BankError("asaas_invalid_authorization", 0, true);
    }
    const expires = immediate.expirationDate ? Date.parse(`${immediate.expirationDate.replace(" ", "T")}-03:00`) : Date.now() + 86_400_000;
    const { error } = await admin.rpc("attach_pix_automatic_entry_authorization", {
      p_sale_id: sale.id, p_reservation_id: reservationId, p_environment: config.environment, p_remote_id: authorization.id, p_frequency: frequency,
      p_value_cents: Number(sale.installment_cents), p_customer_id: customerId, p_copy_paste: authorization.payload,
      p_expires_at: new Date(Number.isFinite(expires) ? expires : Date.now() + 86_400_000).toISOString(), p_conciliation_identifier: immediate.conciliationIdentifier,
    });
    if (error) throw new BankError("pix_automatic_authorization_attach_failed", 0, true);
    attached = true;
    const { error: saveError } = await admin.from("asaas_operations").update({ remote_id: authorization.id, state: "created", updated_at: new Date().toISOString() })
      .eq("id", operation.id).eq("creator", operation.creator);
    if (saveError) logger.error({ code: saveError.code, saleId }, "Pix Automático operation result save failed");
    return "created";
    } catch (caught) {
      let ambiguous = !(caught instanceof BankError) || caught.ambiguous;
      if (remoteAuthorizationId) {
        try {
          let current = await getPixAutomaticAuthorization(config, remoteAuthorizationId);
          if (current.status === "CREATED") {
            await asaasRequest(config, `/pix/automatic/authorizations/${encodeURIComponent(remoteAuthorizationId)}`, "DELETE");
            current = await getPixAutomaticAuthorization(config, remoteAuthorizationId);
          }
          if (["CANCELLED", "REFUSED", "EXPIRED"].includes(current.status)) { remoteAuthorizationId = undefined; ambiguous = false; }
        } catch { ambiguous = true; }
      }
      const { error: saveError } = await admin.from("asaas_operations").update({ state: ambiguous ? "uncertain" : "rejected", remote_id: remoteAuthorizationId ?? null,
        updated_at: new Date().toISOString() }).eq("id", operation.id).eq("creator", operation.creator);
      if (saveError) logger.error({ code: saveError.code, saleId }, "Pix Automático ambiguous result save failed");
      logger.warn({ saleId, code: caught instanceof Error ? caught.message : "unknown", ambiguous }, "Pix Automático authorization failed");
      return ambiguous || saveError ? "uncertain" : "failed";
    }
  } catch (caught) {
    logger.warn({ saleId, code: caught instanceof Error ? caught.message : "unknown" }, "Pix Automático authorization failed");
    return "failed";
  } finally {
    if (!attached) {
      if (remoteAuthorizationId) {
        try {
          await asaasRequest(config, `/pix/automatic/authorizations/${encodeURIComponent(remoteAuthorizationId)}`, "DELETE");
          await admin.from("pix_automatic_authorizations").update({ status: "cancelled", cancellation_reason: "Falha ao registrar autorização", updated_at: new Date().toISOString() })
            .eq("sale_id", sale.id).eq("remote_id", remoteAuthorizationId).in("status", ["created", "active"]);
        } catch (caught) {
          logger.error({ saleId, code: caught instanceof Error ? caught.message : "unknown" }, "Pix Automático orphan authorization cancellation failed");
        }
      }
      await admin.rpc("release_sale_payment_creation", { p_reservation_id: reservationId });
    }
  }
}

/** Another entry method was chosen: cancels the open (not yet paid) authorization so its QR cannot pay the entry too. */
export async function cancelOpenAuthorization(saleId: string) {
  const config = getBankConfig();
  const admin = createSupabaseAdminClient();
  if (!config || !admin) return false;
  const { data: live, error: lookupError } = await admin.from("pix_automatic_authorizations").select("id, remote_id, status").eq("sale_id", saleId).in("status", ["created", "active"]).maybeSingle();
  if (lookupError) {
    logger.warn({ saleId, code: lookupError.code ?? "unknown" }, "Pix Automático authorization lookup failed");
    return false;
  }
  if (!live) return true;
  if (live.status === "active") return false;
  try { await asaasRequest(config, `/pix/automatic/authorizations/${live.remote_id}`, "DELETE"); }
  catch (caught) { logger.warn({ saleId, code: caught instanceof Error ? caught.message : "unknown" }, "Pix Automático cancellation failed"); return false; }
  const { error } = await admin.from("pix_automatic_authorizations").update({ status: "cancelled", cancellation_reason: "Outra forma de pagamento da entrada", updated_at: new Date().toISOString() }).eq("id", live.id);
  return !error;
}

/** Cancelled sale: its live authorization is cancelled at Asaas, so no further installment is debited. */
export async function cancelAuthorizationsOfCancelledSales() {
  const config = getBankConfig();
  const admin = createSupabaseAdminClient();
  if (!config || !admin) return { cancelled: 0, failed: 1 };
  const { data, error } = await admin.from("pix_automatic_authorizations").select("id, sale_id, remote_id, sales!inner(status)")
    .eq("environment", config.environment).in("status", ["created", "active"]).eq("sales.status", "cancelled").limit(20);
  if (error) {
    logger.warn({ code: error.code ?? "unknown" }, "Pix Automático cancelled-sale selection failed");
    return { cancelled: 0, failed: 1 };
  }
  let cancelled = 0, failed = 0;
  for (const row of data ?? []) {
    try { await asaasRequest(config, `/pix/automatic/authorizations/${row.remote_id}`, "DELETE"); }
    catch (caught) { failed++; logger.warn({ saleId: row.sale_id, code: caught instanceof Error ? caught.message : "unknown" }, "Pix Automático cancellation failed"); continue; }
    const { error } = await admin.from("pix_automatic_authorizations").update({ status: "cancelled", cancellation_reason: "Venda cancelada", updated_at: new Date().toISOString() }).eq("id", row.id);
    if (error) failed++; else cancelled++;
  }
  return { cancelled, failed };
}

/** Business days from `from` to `to` using the collection calendar. */
function businessDaysBetween(from: string, to: string, holidays: ReadonlySet<string>) {
  let count = 0;
  for (let day = new Date(`${from}T12:00:00Z`); day.toISOString().slice(0, 10) < to; day.setUTCDate(day.getUTCDate() + 1)) {
    const weekday = day.getUTCDay();
    if (weekday !== 0 && weekday !== 6 && !holidays.has(day.toISOString().slice(0, 10))) count++;
  }
  return count;
}

/**
 * Daily: for each active authorization, creates the Pix Automático instruction of every open installment due in
 * 3 to 10 business days (Asaas accepts 2 to 10; one day of operational margin). Installments that already have a
 * charge are skipped; the regular settlement pays them when the debit happens.
 */
export async function issueAutomaticInstallments(today: string) {
  const config = getBankConfig();
  const admin = createSupabaseAdminClient();
  if (!config || !admin) return { created: 0, failed: 1, eligible: null };
  const { data: calendar, error: calendarError } = await admin.rpc("collection_policy_calendar");
  if (calendarError || !Array.isArray(calendar?.holidays)) {
    logger.warn({ code: calendarError?.code ?? "invalid_calendar" }, "Pix Automático collection calendar unavailable");
    return { created: 0, failed: 1, eligible: null };
  }
  const holidays = new Set<string>(calendar.holidays);
  let created = 0, failed = 0, issuanceFailures = 0;
  let afterId = "";
  while (true) {
    let query = admin.from("pix_automatic_authorizations").select("id, sale_id, remote_id, customer_id")
      .eq("environment", config.environment).eq("status", "active").order("id").limit(500);
    if (afterId) query = query.gt("id", afterId);
    const { data: authorizations, error: authorizationError } = await query;
    if (authorizationError) {
      failed++;
      logger.warn({ code: authorizationError.code ?? "unknown" }, "Pix Automático authorization selection failed");
      break;
    }
    if (!authorizations?.length) break;
    for (const authorization of authorizations) {
      const { data: installments, error: installmentsError } = await admin.from("installments").select("id, installment_number, amount_cents, due_on, provider_charge_id, boleto_url, agreement_id")
        .eq("sale_id", authorization.sale_id).not("status", "in", "(paid,cancelled)").gt("due_on", today).order("installment_number");
      if (installmentsError) {
        failed++;
        logger.warn({ saleId: authorization.sale_id, code: installmentsError.code ?? "unknown" }, "Pix Automático installment selection failed");
        continue;
      }
      if (!installments?.length) continue;
      const { data: sale, error: saleError } = await admin.from("sales").select("store_id, application_id").eq("id", authorization.sale_id).maybeSingle();
      if (saleError || !sale) {
        failed++;
        logger.warn({ saleId: authorization.sale_id, code: saleError?.code ?? "not_found" }, "Pix Automático sale lookup failed");
        continue;
      }
      const { data: application, error: applicationError } = await admin.from("applications").select("protocol, customer_id").eq("id", sale.application_id).maybeSingle();
      if (applicationError || !application) {
        failed++;
        logger.warn({ saleId: authorization.sale_id, code: applicationError?.code ?? "not_found" }, "Pix Automático application lookup failed");
        continue;
      }
      const { data: customer, error: customerError } = await admin.from("customers").select("full_name, cpf").eq("id", application.customer_id).maybeSingle();
      if (customerError || !customer) {
        failed++;
        logger.warn({ saleId: authorization.sale_id, code: customerError?.code ?? "not_found" }, "Pix Automático customer lookup failed");
        continue;
      }
      for (const item of installments) {
        if (item.provider_charge_id || item.boleto_url || item.agreement_id) continue;
        const days = businessDaysBetween(today, item.due_on, holidays);
        if (days < 3 || days > 10) continue;
        const { data: existing, error: operationError } = await admin.from("asaas_operations").select("id").eq("environment", config.environment).eq("kind", "charge").eq("target_reference", `installment:${item.id}`).in("state", ["creating", "created", "uncertain"]).maybeSingle();
        if (operationError) {
          failed++;
          logger.warn({ installment: item.id, code: operationError.code ?? "unknown" }, "Pix Automático charge lookup failed");
          continue;
        }
        if (existing) continue;
        try {
          await createPixCharge(config, {
            amountCents: Number(item.amount_cents), description: `Parcela ${item.installment_number} ${application.protocol} - CredCompras (Pix Automático)`,
            externalReference: `installment:${item.id}`, expiresInSeconds: 86_400, dueDate: item.due_on,
            payer: { name: customer.full_name, document: customer.cpf }, idempotencyKey: `pix-automatico-${item.id}`,
            pixAutomaticAuthorizationId: authorization.remote_id,
          });
          created++;
        } catch (caught) {
          failed++;
          issuanceFailures++;
          logger.warn({ installment: item.id, code: caught instanceof Error ? caught.message : "unknown" }, "Pix Automático installment failed");
        }
      }
    }
    afterId = authorizations[authorizations.length - 1].id;
    if (authorizations.length < 500) break;
  }
  return { created, failed, eligible: failed === issuanceFailures ? created + issuanceFailures : null };
}
