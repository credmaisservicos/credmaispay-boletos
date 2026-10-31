import { NextResponse } from "next/server";
import { BANK_PROVIDER, amountToCents, getBankConfig, getPixCharge, verifyBankWebhook } from "@/lib/bank/credmaispay";
import { logger } from "@/lib/logger";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

type WebhookBody = { id?: string; type?: string; createdAt?: string; data?: Record<string, unknown> };

const text = (value: unknown) => (typeof value === "string" && value.length <= 200 ? value : typeof value === "number" ? String(value) : null);

/**
 * Signed webhook from CredMaisPay Bank. Unauthenticated or stale events are rejected before any
 * database access; each event id is processed once (database-level dedupe). Non-2xx responses make
 * the bank retry, so only transient failures return 5xx.
 */
export async function POST(request: Request) {
  const secret = process.env.CREDMAISPAY_BANK_WEBHOOK_SECRET;
  const config = getBankConfig();
  const admin = createSupabaseAdminClient();
  if (!secret || !config || !admin) return NextResponse.json({ error: "not_configured" }, { status: 503 });

  const rawBody = await request.text();
  if (rawBody.length > 64_000 || !verifyBankWebhook(rawBody, request.headers, secret)) {
    return NextResponse.json({ error: "invalid_signature" }, { status: 401 });
  }

  let body: WebhookBody;
  try { body = JSON.parse(rawBody) as WebhookBody; } catch { return NextResponse.json({ error: "invalid_body" }, { status: 400 }); }
  const eventId = text(request.headers.get("x-webhook-id")) ?? text(body.id);
  const type = text(request.headers.get("x-webhook-event")) ?? text(body.type);
  if (!eventId || !type) return NextResponse.json({ error: "invalid_event" }, { status: 400 });
  const data = body.data ?? {};

  if (type === "charge.paid") {
    const chargeId = text(data.chargeId);
    const amountCents = amountToCents(data.amount, "cents");
    if (!chargeId || !Number.isSafeInteger(amountCents) || amountCents <= 0) return NextResponse.json({ error: "invalid_event" }, { status: 400 });

    // Pix charges are re-checked at the API before releasing anything, as the bank recommends.
    if (data.method === "PIX") {
      try {
        const charge = await getPixCharge(config, chargeId);
        if (charge.status !== "paid") {
          logger.warn({ eventId, status: charge.status }, "Bank webhook charge not paid on confirmation");
          return NextResponse.json({ outcome: "not_confirmed" }, { status: 409 });
        }
      } catch {
        return NextResponse.json({ error: "confirmation_unavailable" }, { status: 503 });
      }
    }

    const { data: outcome, error } = await admin.rpc("record_provider_payment", {
      p_provider: BANK_PROVIDER,
      p_event_id: eventId,
      p_charge_id: chargeId,
      p_amount_cents: amountCents,
      p_paid_at: text(body.createdAt) ?? new Date().toISOString(),
    });
    if (error) {
      logger.error({ code: error.code, eventId }, "Failed to record bank payment");
      return NextResponse.json({ error: "record_failed" }, { status: 500 });
    }
    if (outcome !== "installment_paid" && outcome !== "entry_paid" && outcome !== "duplicate" && outcome !== "already_paid") {
      logger.warn({ eventId, outcome }, "Bank payment needs operator review");
    }
    return NextResponse.json({ outcome });
  }

  if (type === "transfer.completed" || type === "pix.payout.completed" || type === "pix.payout.failed") {
    const transferId = text(data.id) ?? text(data.transferId) ?? text(data.payoutId);
    if (!transferId) return NextResponse.json({ error: "invalid_event" }, { status: 400 });
    const { data: outcome, error } = await admin.rpc("record_payout_event", {
      p_provider: BANK_PROVIDER,
      p_event_id: eventId,
      p_transfer_id: transferId,
      p_success: type !== "pix.payout.failed",
      p_error_code: text(data.reason) ?? text(data.error),
    });
    if (error) {
      logger.error({ code: error.code, eventId }, "Failed to record bank payout event");
      return NextResponse.json({ error: "record_failed" }, { status: 500 });
    }
    return NextResponse.json({ outcome });
  }

  // Other events (credit, investments, consortium…) are not used by this system.
  return NextResponse.json({ outcome: "ignored" });
}
