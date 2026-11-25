import { NextResponse } from "next/server";
import { getBankConfig, verifyAsaasWebhook, internalChargeId, amountToCents, recoverTransfer, isUnpaidCancellation } from "@/lib/bank/asaas";
import { asaasRequest, getPayment, getPixAutomaticAuthorization, getTransfer } from "@/lib/bank/asaas-api";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { readBoundedJson, BodyTooLargeError } from "@/lib/http/bounded-body";
import { logger } from "@/lib/logger";
const text = (value: unknown) => typeof value === "string" && value.length > 0 && value.length <= 200 ? value : null;
const json = NextResponse.json;
const UNATTACHED_GRACE_MS = 10 * 60_000;
function safeFailureCode(error: unknown) {
  const candidate = error && typeof error === "object" && "code" in error
    ? (error as { code?: unknown }).code
    : error instanceof Error ? error.name : null;
  return typeof candidate === "string" && /^[A-Za-z0-9_.:-]{1,100}$/.test(candidate) ? candidate : "unexpected_error";
}
export async function POST(request: Request) {
  const config = getBankConfig(), secret = process.env.ASAAS_WEBHOOK_TOKEN;
  if (!config || !secret) return json({ error: "not_configured" }, { status: 503 });
  if (!verifyAsaasWebhook(request.headers, secret, config.apiKey)) return json({ error: "unauthorized" }, { status: 401 });
  let body: Record<string, unknown>;
  try { const parsed = await readBoundedJson(request, 64_000); if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return json({ error: "invalid_event" }, { status: 400 }); body = parsed as Record<string, unknown>; }
  catch (error) { return json({ error: "invalid_body" }, { status: error instanceof BodyTooLargeError ? 413 : 400 }); }
  const rawEventId = text(body.id), type = text(body.event);
  const eventId = rawEventId && rawEventId.length <= 180 ? `${config.environment}:${rawEventId}` : null;
  const object = type?.startsWith("PAYMENT_") ? body.payment : type?.startsWith("TRANSFER_") ? body.transfer : type?.startsWith("PIX_AUTOMATIC_") ? body.authorization : null;
  const remoteId = object && typeof object === "object" ? text((object as Record<string, unknown>).id) : null;
  if (!type) return json({ error: "invalid_event" }, { status: 400 });
  // The account is subscribed to many more events than this app uses; a 4xx/5xx here would pause the sequential queue.
  if (!eventId || !remoteId || !/^[A-Za-z0-9_-]{1,120}$/.test(remoteId)) { console.warn(JSON.stringify({ level: 40, time: Date.now(), msg: "Asaas webhook event ignored", event: type.slice(0, 80) })); return json({ outcome: "ignored" }); }
  const admin = createSupabaseAdminClient();
  if (!admin) return json({ error: "not_configured" }, { status: 503 });
  const { error: saveError } = await admin.from("asaas_webhook_log").upsert({ event_id: eventId, event_type: type, remote_id: remoteId }, { onConflict: "event_id", ignoreDuplicates: true });
  if (saveError) return json({ error: "persistence_unavailable" }, { status: 503 });
  const { data: logged, error: logError } = await admin.from("asaas_webhook_log").select("*").eq("event_id", eventId).maybeSingle();
  if (logError || !logged) return json({ error: "persistence_unavailable" }, { status: 503 });
  async function done(outcome: string) {
    const { error } = await admin!.from("asaas_webhook_log").update({ outcome, processed_at: new Date().toISOString() }).eq("event_id", eventId!);
    return error ? json({ error: "persistence_unavailable" }, { status: 503 }) : json({ outcome });
  }
  async function anomaly(reason: string, details: Record<string, unknown> = {}, outcome = "event_mismatch_review", markProcessed = false) {
    const { error } = await admin!.from("asaas_webhook_anomalies").upsert({
      event_id: eventId, recorded_event_type: logged!.event_type, recorded_remote_id: logged!.remote_id,
      received_event_type: type, received_remote_id: remoteId, reason, details,
    }, { onConflict: "event_id,received_event_type,received_remote_id,reason", ignoreDuplicates: true });
    if (error) return json({ error: "anomaly_persistence_unavailable" }, { status: 503 });
    console.warn(JSON.stringify({ level: 40, time: Date.now(), msg: "Asaas webhook anomaly", event: type, reason }));
    return markProcessed ? done(outcome) : json({ outcome });
  }
  async function paymentReview(chargeId: string, amountCents: number, reason: string) {
    const { error } = await admin!.rpc("flag_payment_review", { p_charge_id: chargeId, p_outcome: reason, p_amount_cents: amountCents });
    return error ? json({ error: "review_unavailable" }, { status: 503 }) : anomaly(reason, { charge_id: chargeId, amount_cents: amountCents }, "operator_review_mismatch", true);
  }
  if (logged.event_type !== type || logged.remote_id !== remoteId) return anomaly("event_id_payload_mismatch");
  if (logged.processed_at) return json({ outcome: "duplicate" });
  try {
    if (type.startsWith("PAYMENT_")) {
      if (!["PAYMENT_CONFIRMED", "PAYMENT_RECEIVED", "PAYMENT_REFUNDED", "PAYMENT_PARTIALLY_REFUNDED", "PAYMENT_REFUND_IN_PROGRESS", "PAYMENT_DELETED", "PAYMENT_RECEIVED_IN_CASH_UNDONE", "PAYMENT_CHARGEBACK_REQUESTED"].includes(type)) return done("observed");
      const chargeId = internalChargeId(remoteId, config.environment);
      // A charge the app never created (made by hand in the Asaas panel, for example) has no effect here; a
      // failure on it would block the sequential queue for every later event.
      if (type !== "PAYMENT_RECEIVED") {
        const { data: tracked, error: trackedError } = await admin.from("asaas_operations").select("id").eq("environment", config.environment).eq("kind", "charge").eq("remote_id", remoteId).maybeSingle();
        if (trackedError) return json({ error: "operation_unavailable" }, { status: 503 });
        if (!tracked) {
          const { data: history, error: historyError } = await admin.from("bank_charge_history").select("charge_id").eq("charge_id", chargeId).maybeSingle();
          if (historyError) return json({ error: "operation_unavailable" }, { status: 503 });
          if (!history) return done("untracked");
        }
      }
      const payment = await getPayment(config, remoteId);
      // Confirmation is not available balance; only the received event settles, except a credit card, which the
      // business accepts as paid when Asaas approves it (the money arrives about 30 days later; chargeback risk is CredMaisPay's).
      const cardConfirmed = type === "PAYMENT_CONFIRMED" && payment.billingType === "CREDIT_CARD" && payment.status === "CONFIRMED";
      if (type === "PAYMENT_CONFIRMED" && !cardConfirmed) return done("awaiting_available_balance");
      const gross = amountToCents(payment.value, "reais");
      const { data: op, error: opError } = type === "PAYMENT_RECEIVED" || cardConfirmed
        ? await admin.from("asaas_operations").select("*").eq("environment", config.environment).eq("kind", "charge").eq("external_reference", payment.externalReference).maybeSingle()
        : { data: null, error: null };
      if (opError) return json({ error: "operation_unavailable" }, { status: 503 });
      if (type !== "PAYMENT_RECEIVED" && !cardConfirmed) {
        if (type === "PAYMENT_DELETED" && isUnpaidCancellation(payment)) {
          const { error: closeError } = await admin.from("asaas_operations").update({ state: "closed", updated_at: new Date().toISOString() }).eq("environment", config.environment).eq("kind", "charge").eq("remote_id", remoteId).eq("external_reference", payment.externalReference).eq("customer_id", payment.customer);
          if (closeError) return json({ error: "cancellation_save_failed" }, { status: 503 });
          return done("observed");
        }
        const { error } = await admin.rpc("record_asaas_payment_review", { p_event_id: eventId, p_charge_id: chargeId, p_outcome: `asaas:${type}`, p_amount_cents: gross });
        return error ? json({ error: "review_unavailable" }, { status: 503 }) : done("operator_review");
      }
      if (payment.status !== "RECEIVED" && !cardConfirmed) {
        if (op) return anomaly("payment_received_status_pending", { charge_id: chargeId, provider_status: payment.status }, "operator_review_status_pending", true);
        const conciliation = text((payment as unknown as Record<string, unknown>).pixQrCodeId);
        if (conciliation) {
          const { data: authorization, error: authorizationError } = await admin.from("pix_automatic_authorizations").select("id").eq("environment", config.environment).eq("conciliation_identifier", conciliation).maybeSingle();
          if (authorizationError) return json({ error: "authorization_unavailable" }, { status: 503 });
          if (authorization) return anomaly("payment_received_status_pending", { charge_id: chargeId, provider_status: payment.status }, "operator_review_status_pending", true);
        }
      }
      if (op) {
        const base = payment.originalValue == null ? gross : amountToCents(payment.originalValue, "reais");
        if (payment.customer !== op.customer_id || payment.billingType !== op.billing_type || base !== Number(op.amount_cents) || gross < base || (op.remote_id && op.remote_id !== remoteId)) return paymentReview(chargeId, gross, "payment_mismatch");
        const { error: adoptError } = await admin.from("asaas_operations").update({ remote_id: remoteId, state: "created", updated_at: new Date().toISOString() }).eq("id", op.id);
        if (adoptError) return json({ error: "operation_unavailable" }, { status: 503 });
        const { error: rememberError } = await admin.rpc("remember_asaas_charge", { p_operation: op.id });
        if (rememberError) return json({ error: "attachment_pending" }, { status: 503 });
        const { data: history, error: historyError } = await admin.from("bank_charge_history").select("charge_id").eq("charge_id", chargeId).maybeSingle();
        if (historyError) return json({ error: "attachment_pending" }, { status: 503 });
        if (!history) {
          // Give the issuing request time to attach; after that, review instead of blocking the sequential queue.
          if (Date.now() - Date.parse(String(logged.received_at)) < UNATTACHED_GRACE_MS) return json({ error: "attachment_pending" }, { status: 503 });
          const { error: flagError } = await admin.rpc("flag_unattached_asaas_payment", { p_operation: op.id, p_remote_id: remoteId, p_amount_cents: gross });
          return flagError ? json({ error: "review_unavailable" }, { status: 503 }) : done("operator_review_unattached");
        }
        if (type === "PAYMENT_RECEIVED") {
          const net = amountToCents(payment.netValue, "reais");
          if (!Number.isSafeInteger(net) || net < 0 || net > gross) return paymentReview(chargeId, gross, "invalid_provider_fee");
          const { error: receiptError } = await admin.from("asaas_receipts").upsert({ environment: config.environment, payment_id: remoteId, operation_id: op.id, gross_cents: gross, net_cents: net, fee_cents: gross - net, received_at: new Date().toISOString() }, { onConflict: "environment,payment_id", ignoreDuplicates: true });
          if (receiptError) return json({ error: "receipt_unavailable" }, { status: 503 });
        }
      }
      if (!op) {
        // Not created by the app. The first Pix Automático payment is matched by its QR conciliation identifier
        // and remembered as the sale entry; the normal settlement below then pays it.
        const conciliation = text((payment as unknown as Record<string, unknown>).pixQrCodeId);
        if (conciliation) {
          const { data: entrySale, error: entryError } = await admin.rpc("attach_pix_automatic_entry_payment", { p_conciliation: conciliation, p_charge_id: chargeId, p_amount_cents: gross });
          // A different amount or a paid entry is left for the operator (200, so the sequential queue keeps going).
          if (entryError?.code === "22023") return done("operator_review_pix_automatic_entry");
          if (entryError) return json({ error: "attachment_pending" }, { status: 503 });
          // Only a payment matched to an authorization is recorded; other Pix payments are not ours.
          if (entrySale) {
          // The receipt records gross, net and fee even without a local operation (operation_id is nullable since migration 184).
          const entryNet = amountToCents(payment.netValue, "reais");
          if (!Number.isSafeInteger(entryNet) || entryNet < 0 || entryNet > gross) return paymentReview(chargeId, gross, "invalid_provider_fee");
          const { error: entryReceiptError } = await admin.from("asaas_receipts").upsert({ environment: config.environment, payment_id: remoteId, operation_id: null, gross_cents: gross, net_cents: entryNet, fee_cents: gross - entryNet, received_at: new Date().toISOString() }, { onConflict: "environment,payment_id", ignoreDuplicates: true });
          if (entryReceiptError) return json({ error: "receipt_unavailable" }, { status: 503 });
          }
        }
      }
      const paidDay = payment.paymentDate ?? payment.clientPaymentDate ?? (cardConfirmed ? payment.confirmedDate : undefined);
      if (!paidDay || !/^\d{4}-\d{2}-\d{2}$/.test(paidDay)) return json({ error: "payment_date_unavailable" }, { status: 503 });
      const paidAt = new Date(`${paidDay}T12:00:00-03:00`);
      if (!Number.isFinite(paidAt.getTime()) || paidAt.toISOString().slice(0, 10) !== paidDay) return paymentReview(chargeId, gross, "invalid_payment_date");
      const { data: outcome, error } = await admin.rpc("record_provider_payment", { p_provider: "asaas", p_event_id: eventId, p_charge_id: chargeId,
        p_amount_cents: gross, p_paid_at: paidAt.toISOString() });
      if (error) return json({ error: "settlement_unavailable" }, { status: 503 });
      if (!["installment_paid", "entry_paid", "fee_paid", "topup_paid", "payoff_paid", "agreement_installment_paid", "bundle_paid", "duplicate"].includes(String(outcome))) {
        const { error: reviewError } = await admin.rpc("flag_payment_review", { p_charge_id: chargeId, p_outcome: String(outcome), p_amount_cents: gross });
        if (reviewError) return json({ error: "review_unavailable" }, { status: 503 });
        return done("operator_review");
      }
      return done(String(outcome));
    }
    if (type.startsWith("PIX_AUTOMATIC_")) {
      // Pix Automático authorizations: the status is read from the API and recorded; the sale flow uses it.
      const authorization = await getPixAutomaticAuthorization(config, remoteId);
      const { data: known, error: knownError } = await admin.from("pix_automatic_authorizations").select("id").eq("environment", config.environment).eq("remote_id", remoteId).maybeSingle();
      if (knownError) return json({ error: "authorization_unavailable" }, { status: 503 });
      if (!known) {
        const webhookAuthorization = body.authorization && typeof body.authorization === "object" && !Array.isArray(body.authorization)
          ? body.authorization as Record<string, unknown> : null;
        const apiContractId = typeof authorization.contractId === "string" && authorization.contractId.length <= 100 ? authorization.contractId : null;
        const webhookContractId = typeof webhookAuthorization?.contractId === "string" && webhookAuthorization.contractId.length <= 100 ? webhookAuthorization.contractId : null;
        const contractId = apiContractId ?? webhookContractId;
        if (!contractId) return done("untracked_authorization");
        const { data: operation, error: operationError } = await admin.from("asaas_operations").select("id, creator, state, target_reference, remote_id, created_at")
          .eq("environment", config.environment).eq("kind", "authorization").eq("external_reference", contractId).maybeSingle();
        if (operationError) return json({ error: "authorization_unavailable" }, { status: 503 });
        if (!operation || !/^pix-auto-entry:[0-9a-f-]{36}$/i.test(String(operation.target_reference))) return done("untracked_authorization");
        if (operation.remote_id && operation.remote_id !== remoteId) {
          return anomaly("pix_automatic_authorization_unmatched", { operation_id: operation.id, authorization_status: authorization.status }, "operator_review_authorization", true);
        }
        let operationState = operation.state;
        if (operationState === "creating") {
          const ageMs = Date.now() - Date.parse(String(operation.created_at));
          if (!Number.isFinite(ageMs) || ageMs < UNATTACHED_GRACE_MS) return json({ error: "authorization_attachment_pending" }, { status: 503 });
          const { data: recovered, error: recoveryError } = await admin.from("asaas_operations").update({ state: "uncertain", remote_id: remoteId, updated_at: new Date().toISOString() })
            .eq("id", operation.id).eq("creator", operation.creator).eq("state", "creating").select("id").maybeSingle();
          if (recoveryError || !recovered) return json({ error: "authorization_attachment_pending" }, { status: 503 });
          operationState = "uncertain";
        }
        if (operationState !== "uncertain") return done("untracked_authorization");
        if (authorization.status === "CREATED") {
          try {
            await asaasRequest(config, `/pix/automatic/authorizations/${encodeURIComponent(remoteId)}`, "DELETE");
            if ((await getPixAutomaticAuthorization(config, remoteId)).status !== "CANCELLED") return json({ error: "authorization_cancellation_pending" }, { status: 503 });
          } catch { return json({ error: "authorization_cancellation_pending" }, { status: 503 }); }
        } else if (!["CANCELLED", "REFUSED", "EXPIRED"].includes(authorization.status)) {
          const { data: saved, error: saveError } = await admin.from("asaas_operations").update({ remote_id: remoteId, updated_at: new Date().toISOString() })
            .eq("id", operation.id).eq("creator", operation.creator).eq("state", "uncertain").select("id").maybeSingle();
          if (saveError || !saved) return json({ error: "authorization_unavailable" }, { status: 503 });
          return anomaly("pix_automatic_authorization_unmatched", { operation_id: operation.id, authorization_status: authorization.status }, "operator_review_authorization", true);
        }
        const { data: closed, error: closeError } = await admin.from("asaas_operations").update({ state: "rejected", remote_id: null, updated_at: new Date().toISOString() })
          .eq("id", operation.id).eq("creator", operation.creator).eq("state", "uncertain").select("id").maybeSingle();
        if (closeError || !closed) return json({ error: "authorization_unavailable" }, { status: 503 });
        return done("authorization_reconciled_cancelled");
      }
      const status = ({ ACTIVE: "active", REFUSED: "refused", CANCELLED: "cancelled", EXPIRED: "expired" } as Record<string, string>)[authorization.status] ?? "created";
      const { error: statusError } = await admin.from("pix_automatic_authorizations").update({ status, cancellation_reason: authorization.cancellationReason ?? null, updated_at: new Date().toISOString() }).eq("id", known.id);
      return statusError ? json({ error: "authorization_save_failed" }, { status: 503 }) : done(`authorization_${status}`);
    }
    const transfer = await getTransfer(config, remoteId), transferId = `asaas:${config.environment}:${remoteId}`;
    const { data: knownOp, error } = await admin.from("asaas_operations").select("*").eq("environment", config.environment).eq("kind", "transfer").eq("remote_id", remoteId).maybeSingle();
    const op = knownOp ?? await recoverTransfer(config, transfer);
    if (error) return json({ error: "transfer_attachment_pending" }, { status: 503 });
    if (!op) {
      // Same grace as an unattached charge: a transfer the app cannot match goes to review instead of blocking the queue.
      if (Date.now() - Date.parse(String(logged.received_at)) < UNATTACHED_GRACE_MS) return json({ error: "transfer_attachment_pending" }, { status: 503 });
      console.warn(JSON.stringify({ level: 40, time: Date.now(), msg: "Asaas transfer without operation", transferStatus: transfer.status }));
      return done("untracked_transfer");
    }
    if (amountToCents(transfer.value, "reais") !== Number(op.amount_cents)) return anomaly("transfer_amount_mismatch", { operation_id: op.id }, "transfer_mismatch_review", true);
    if (transfer.transferFee != null) {
      const fee = amountToCents(transfer.transferFee, "reais");
      if (!Number.isSafeInteger(fee) || fee < 0) return anomaly("invalid_transfer_fee", { operation_id: op.id }, "transfer_mismatch_review", true);
      const { error: feeError } = await admin.from("asaas_operations").update({ result: { ...op.result, transferFeeCents: fee, remoteStatus: transfer.status } }).eq("id", op.id);
      if (feeError) return json({ error: "transfer_fee_save_failed" }, { status: 503 });
    }
    if (!["DONE", "FAILED", "CANCELLED"].includes(String(transfer.status))) return done("processing");
    const { error: bindError } = await admin.rpc("attach_recovered_asaas_transfer", { p_operation: op.id, p_transfer: transferId });
    if (bindError) return json({ error: "transfer_attachment_pending" }, { status: 503 });
    const { data: outcome, error: recordError } = await admin.rpc("record_payout_event", { p_provider: "asaas", p_event_id: eventId, p_transfer_id: transferId, p_success: transfer.status === "DONE", p_error_code: transfer.status === "DONE" ? null : `asaas_${String(transfer.status).toLowerCase()}` });
    return recordError ? json({ error: "transfer_record_failed" }, { status: 503 }) : done(String(outcome));
  } catch (caught) {
    logger.error({ eventType: /^[A-Z_]{1,80}$/.test(type) ? type : "unknown", code: safeFailureCode(caught) }, "Asaas webhook processing failed; provider will retry");
    return json({ error: "provider_confirmation_unavailable" }, { status: 503 });
  }
}