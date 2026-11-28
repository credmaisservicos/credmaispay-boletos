import { NextResponse } from "next/server";
import { issueAutomaticInstallments } from "@/lib/bank/pix-automatic";
import { heartbeatWriteError } from "@/lib/health";
import { logger } from "@/lib/logger";
import { bearerMatches } from "@/lib/security/secret";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { todayInBrazil } from "@/lib/ui/labels";

/** Creates the Pix Automático instructions of installments entering the 3 to 10 business days window. Idempotent. */
export async function POST(request: Request) {
  if (!bearerMatches(request.headers.get("authorization"), process.env.CRON_SECRET)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const started = performance.now();
  const { eligible, ...result } = await issueAutomaticInstallments(todayInBrazil());
  const durationMs = Math.floor(performance.now() - started);
  const admin = createSupabaseAdminClient();
  if (!admin) return NextResponse.json({ ...result, error: "heartbeat_persistence_failed" }, { status: 503 });
  const persistenceError = await heartbeatWriteError(() => admin.rpc("record_heartbeat", {
    p_job: "pix_automatico", p_ok: !result.failed, p_error: result.failed ? "falhas_nos_debitos" : null,
    p_details: { ...result, duration_ms: durationMs, issuance_eligible: eligible },
  }));
  if (persistenceError) {
    logger.error({ code: persistenceError }, "Automatic Pix heartbeat could not be saved");
    return NextResponse.json({ ...result, error: "heartbeat_persistence_failed" }, { status: 503 });
  }
  return NextResponse.json(result, { status: result.failed ? 503 : 200 });
}
