import { NextResponse } from "next/server";
import { BankError, createPixPayout, createTransfer, getBankConfig } from "@/lib/bank/credmaispay";
import { logger } from "@/lib/logger";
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
  source: "installment" | "entry" | "agreement";
  installment_number: number | null;
  key_generation: number;
};

/**
 * Authenticated cron worker: sends pending payouts (repasses) to each store. The idempotency key is
 * fixed per payout, so a retry can never pay twice; ambiguous results stay "processing" for review.
 */
export async function POST(request: Request) {
  if (!bearerMatches(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const config = getBankConfig();
  const admin = createSupabaseAdminClient();
  if (!config || !admin) return NextResponse.json({ error: "not_configured" }, { status: 503 });

  const { data, error } = await admin.rpc("claim_store_payouts", { p_limit: 10 });
  if (error) {
    logger.error({ code: error.code }, "Failed to claim store payouts");
    await admin.rpc("record_heartbeat", { p_job: "repasses", p_ok: false, p_error: "claim_failed" });
    return NextResponse.json({ error: "claim_failed" }, { status: 500 });
  }
  const payouts = (data ?? []) as ClaimedPayout[];
  const results: string[] = [];

  for (const payout of payouts) {
    const description = `Repasse CredMaisPay ${payout.protocol} ${payout.source === "entry" ? "entrada" : payout.source === "agreement" ? "acordo" : `parcela ${payout.installment_number}`}`;
    // Same key for a stuck payout (the bank returns the first result); new key after a definitive failure.
    const idempotencyKey = payout.key_generation > 0 ? `repasse-${payout.payout_id}-r${payout.key_generation}` : `repasse-${payout.payout_id}`;
    let outcome: "completed" | "processing" | "failed";
    let transferId: string | null = null;
    let errorCode: string | null = null;
    try {
      const transfer = payout.payout_method === "transfer"
        ? await createTransfer(config, { amountCents: payout.amount_cents, to: payout.payout_destination, description, idempotencyKey })
        : await createPixPayout(config, { amountCents: payout.amount_cents, pixKey: payout.payout_destination, pixKeyType: payout.payout_pix_key_type ?? "", description, idempotencyKey });
      transferId = typeof transfer.id === "string" ? transfer.id : null;
      outcome = transfer.status === "completed" || transfer.status === "settled" ? "completed" : "processing";
    } catch (caught) {
      const bankError = caught instanceof BankError ? caught : new BankError("unexpected_error", 0, true);
      errorCode = bankError.code;
      outcome = bankError.ambiguous ? "processing" : "failed";
    }
    const { error: finishError } = await admin.rpc("finish_store_payout", {
      p_payout_id: payout.payout_id, p_outcome: outcome, p_transfer_id: transferId, p_error_code: errorCode,
    });
    if (finishError) logger.error({ code: finishError.code, payoutId: payout.payout_id }, "Failed to update payout state");
    results.push(outcome);
  }

  await admin.rpc("record_heartbeat", { p_job: "repasses", p_ok: true, p_details: { claimed: payouts.length } });
  return NextResponse.json({
    claimed: payouts.length,
    completed: results.filter((item) => item === "completed").length,
    processing: results.filter((item) => item === "processing").length,
    failed: results.filter((item) => item === "failed").length,
  });
}
