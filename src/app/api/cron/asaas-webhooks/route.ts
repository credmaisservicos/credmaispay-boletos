import { NextResponse } from "next/server";
import { getBankConfig } from "@/lib/bank/asaas";
import { processAsaasWebhook } from "@/lib/bank/asaas-webhook";
import { heartbeatWriteError } from "@/lib/health";
import { bearerMatches } from "@/lib/security/secret";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import type { Database } from "@/lib/supabase/database.types";

type ClaimedEvent = Database["public"]["Functions"]["claim_asaas_webhooks"]["Returns"][number];
const logFailure = (message: string, code: string) => console.error(JSON.stringify({ level: 50, msg: message, code }));

export async function POST(request: Request) {
  if (!bearerMatches(request.headers.get("authorization"), process.env.CRON_SECRET)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const config = getBankConfig(), admin = createSupabaseAdminClient();
  if (!config || !admin) return NextResponse.json({ error: "not_configured" }, { status: 503 });
  const started = performance.now();
  const { data, error } = await admin.rpc("claim_asaas_webhooks", { p_environment: config.environment });
  if (error || !data) {
    logFailure("Asaas webhook worker claim failed", error?.code ?? "empty_result");
    await heartbeatWriteError(() => admin.rpc("record_heartbeat", {
      p_job: "asaas_webhook_worker", p_ok: false, p_error: "claim_unavailable",
      p_details: { claimed: null, completed: 0, failed: 0, duration_ms: Math.floor(performance.now() - started) },
    }));
    return NextResponse.json({ error: "claim_unavailable" }, { status: 503 });
  }
  const results = await Promise.all(data.map(async (event: ClaimedEvent) => {
    const args = { p_event_id: event.event_id, p_lease_id: event.lease_id };
    const finish = async (outcome: string | null) => {
      const result = await admin.rpc("finish_asaas_webhook", { ...args, p_outcome: outcome });
      return !result.error && result.data === true;
    };
    let completed = false;
    try {
      if (event.processed_at) return await finish("duplicate");
      await processAsaasWebhook({ config, admin, eventId: event.event_id, type: event.event_type, remoteId: event.remote_id, logged: event,
        body: event.contract_id ? { authorization: { contractId: event.contract_id } } : {},
        finish: async (outcome) => { completed = await finish(outcome); return completed; },
      });
      if (completed) return true;
      await finish(null);
    } catch (error) {
      logFailure("Asaas webhook worker attempt failed", error instanceof Error ? error.name : "unknown");
      /* If this attempt cannot finish or reschedule, the lease expires for a new claim. */
    }
    return false;
  }));
  const failed = results.filter((ok) => !ok).length;
  const result = { claimed: results.length, completed: results.length - failed, failed };
  const beat = await admin.rpc("record_heartbeat", { p_job: "asaas_webhook_worker", p_ok: failed === 0,
    p_error: failed ? "events_pending_retry" : undefined, p_details: { ...result, duration_ms: Math.floor(performance.now() - started) } });
  if (beat.error) logFailure("Asaas webhook worker heartbeat failed", beat.error.code ?? "unknown");
  return NextResponse.json(result, { status: failed || beat.error ? 503 : 200, headers: { "Cache-Control": "no-store" } });
}
