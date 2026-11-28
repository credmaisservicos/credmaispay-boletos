import { NextResponse } from "next/server";
import { BankError, createPixPayout, createTransfer, getBankConfig } from "@/lib/bank/asaas";
import { amountToCents, asaasRequest } from "@/lib/bank/asaas-api";
import { logger } from "@/lib/logger";
import { pushPayoutNotices } from "@/lib/push/send";
import { bearerMatches } from "@/lib/security/secret";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

type ClaimedPayout = {
  payout_id: string;
  store_id: string;
  amount_cents: number;
  payout_method: "transfer" | "pix";
  payout_destination: string;
  payout_pix_key_type: string | null;
  store_name: string;
  protocol: string;
  source: "installment" | "entry" | "agreement" | "advance";
  installment_number: number | null;
  key_generation: number;
};

type ClaimedBatch = {
  batch_id: string;
  store_id: string;
  amount_cents: number;
  payout_method: "transfer" | "pix";
  payout_destination: string;
  payout_pix_key_type: string | null;
  store_name: string;
  payout_count: number;
  key_generation: number;
};

type Transfer = { storeId: string; amountCents: number; method: "transfer" | "pix"; destination: string; pixKeyType: string | null; description: string; idempotencyKey: string };
type Admin = NonNullable<ReturnType<typeof createSupabaseAdminClient>>;

/** One bank transfer: completed, processing (ambiguous, kept for review) or failed (definitive). */
async function sendTransfer(config: NonNullable<ReturnType<typeof getBankConfig>>, input: Transfer) {
  let outcome: "completed" | "processing" | "failed";
  let transferId: string | null = null;
  let errorCode: string | null = null;
  try {
    const transfer = input.method === "transfer"
      ? await createTransfer(config, { storeId: input.storeId, amountCents: input.amountCents, to: input.destination, description: input.description, idempotencyKey: input.idempotencyKey })
      : await createPixPayout(config, { storeId: input.storeId, amountCents: input.amountCents, pixKey: input.destination, pixKeyType: input.pixKeyType ?? "", description: input.description, idempotencyKey: input.idempotencyKey });
    transferId = typeof transfer.id === "string" ? transfer.id : null;
    outcome = transfer.status === "completed" ? "completed" : transfer.status === "failed" ? "failed" : "processing";
    if (outcome === "failed") errorCode = "asaas_transfer_failed";
  } catch (caught) {
    const bankError = caught instanceof BankError ? caught : new BankError("unexpected_error", 0, true);
    errorCode = bankError.code;
    outcome = bankError.ambiguous ? "processing" : "failed";
  }
  return { outcome, transferId, errorCode };
}

/**
 * Grouped transfers (one per store per day, when the setting is on) and retries of stuck ones. The key is fixed
 * per transfer (new generation only after a definitive failure), so a retry can never pay twice.
 */
async function sendBatches(admin: Admin, config: NonNullable<ReturnType<typeof getBankConfig>>, results: string[]) {
  const { data, error } = await admin.rpc("claim_store_payout_batches", { p_limit: 10 });
  if (error) { logger.error({ code: error.code }, "Failed to claim payout batches"); return "batch_claim_failed"; }
  let failure: string | null = null;
  for (const batch of (data ?? []) as ClaimedBatch[]) {
    const result = await sendTransfer(config, {
      storeId: batch.store_id, amountCents: batch.amount_cents, method: batch.payout_method, destination: batch.payout_destination, pixKeyType: batch.payout_pix_key_type,
      description: `Repasse CredMaisPay ${batch.payout_count} pagamento(s) ${batch.store_name}`,
      idempotencyKey: batch.key_generation > 0 ? `repasse-lote-${batch.batch_id}-r${batch.key_generation}` : `repasse-lote-${batch.batch_id}`,
    });
    const { error: finishError } = await admin.rpc("finish_store_payout_batch", {
      p_batch_id: batch.batch_id, p_outcome: result.outcome, p_transfer_id: result.transferId, p_error_code: result.errorCode,
    });
    if (finishError) {
      logger.error({ code: finishError.code, batchId: batch.batch_id }, "Failed to update payout batch state");
      failure = "payout_state_update_failed";
    }
    results.push(result.outcome);
  }
  return failure;
}

/**
 * Authenticated cron worker: sends pending payouts (repasses) to each store. The idempotency key is
 * fixed per payout, so a retry can never pay twice; ambiguous results stay "processing" for review.
 * With "repasse diário agrupado" on, pending payouts go as one transfer per store per day instead.
 */
export async function POST(request: Request) {
  if (!bearerMatches(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const config = getBankConfig();
  const admin = createSupabaseAdminClient();
  if (!config || !admin) return NextResponse.json({ error: "not_configured" }, { status: 503 });

  const started = performance.now();
  const results: string[] = [];
  const { data: settings, error: settingsError } = await admin.from("platform_settings").select("payout_daily_batch, payout_auto_limit_cents").eq("singleton", true).maybeSingle();
  let automaticClaims: ClaimedPayout[] = [];
  let automaticError: string | null = null;
  if (settings?.payout_auto_limit_cents && !settings.payout_daily_batch) {
    try {
      const balanceStartedAt = new Date().toISOString();
      const balance = amountToCents((await asaasRequest(config, "/finance/balance")).balance, "reais");
      if (balance > 0) {
        const { data, error } = await admin.rpc("claim_automatic_store_advances", { p_balance_cents: balance, p_balance_started_at: balanceStartedAt });
        if (error) {
          automaticError = "automatic_claim_failed";
          logger.error({ code: error.code }, "Failed to claim scheduled store advances");
        } else automaticClaims = (data ?? []) as ClaimedPayout[];
      } else if (!Number.isFinite(balance)) automaticError = "automatic_balance_unavailable";
    } catch (error) {
      automaticError = "automatic_balance_unavailable";
      logger.warn({ code: error instanceof BankError ? error.code : "unknown" }, "Unable to confirm balance for automatic advances");
    }
  }
  // Grouped transfers always run (retries of stuck ones); new groups are only made when the setting is on.
  let payoutError = await sendBatches(admin, config, results);
  const batchAttempts = results.length;
  // Setting unreadable: single payouts as before (a payout already in a grouped transfer is never claimed alone).
  const grouped = !settingsError && settings?.payout_daily_batch === true;
  const { data, error } = grouped ? { data: [], error: null } : await admin.rpc("claim_store_payouts", { p_limit: 10 });
  if (error && !automaticClaims.length) {
    logger.error({ code: error.code }, "Failed to claim store payouts");
    await admin.rpc("record_heartbeat", {
      p_job: "repasses", p_ok: false, p_error: "claim_failed",
      p_details: { claimed: null, grouped, batch_attempts: batchAttempts, duration_ms: Math.floor(performance.now() - started) },
    });
    return NextResponse.json({ error: "claim_failed" }, { status: 500 });
  }
  payoutError ??= error ? "claim_failed" : automaticError;
  const payouts = [...automaticClaims, ...((data ?? []) as ClaimedPayout[])];

  for (const payout of payouts) {
    const description = `Repasse CredMaisPay ${payout.protocol} ${payout.source === "advance" ? "antecipação da venda" : payout.source === "entry" ? "entrada" : payout.source === "agreement" ? "acordo" : `parcela ${payout.installment_number}`}`;
    // Same key for a stuck payout (the bank returns the first result); new key after a definitive failure.
    const idempotencyKey = payout.key_generation > 0 ? `repasse-${payout.payout_id}-r${payout.key_generation}` : `repasse-${payout.payout_id}`;
    const { outcome, transferId, errorCode } = await sendTransfer(config, {
      storeId: payout.store_id, amountCents: payout.amount_cents, method: payout.payout_method, destination: payout.payout_destination, pixKeyType: payout.payout_pix_key_type, description, idempotencyKey,
    });
    const { error: finishError } = await admin.rpc("finish_store_payout", {
      p_payout_id: payout.payout_id, p_outcome: outcome, p_transfer_id: transferId, p_error_code: errorCode,
    });
    if (finishError) {
      logger.error({ code: finishError.code, payoutId: payout.payout_id }, "Failed to update payout state");
      payoutError = "payout_state_update_failed";
    }
    results.push(outcome);
  }

  // "Repasse enviado" push for every payout or grouped transfer completed (now or by the bank webhook).
  const pushed = await pushPayoutNotices(admin);
  const outcomes = {
    completed: results.filter((item) => item === "completed").length,
    processing: results.filter((item) => item === "processing").length,
    failed: results.filter((item) => item === "failed").length,
  };
  const { error: heartbeatError } = await admin.rpc("record_heartbeat", {
    p_job: "repasses", p_ok: payoutError === null, p_error: payoutError,
    p_details: { claimed: payouts.length, grouped, automatically_claimed: automaticClaims.length, sent: results.length, pushed, batch_attempts: batchAttempts,
      ...outcomes, duration_ms: Math.floor(performance.now() - started) },
  });
  if (heartbeatError) logger.error({ code: heartbeatError.code }, "Failed to record payout heartbeat");
  const errorCode = payoutError ?? (heartbeatError ? "heartbeat_failed" : null);
  return NextResponse.json({
    ok: errorCode === null,
    ...(errorCode ? { error: errorCode } : {}),
    claimed: payouts.length,
    grouped,
    ...outcomes,
  }, { status: errorCode ? 503 : 200 });
}
