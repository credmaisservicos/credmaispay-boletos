import { NextResponse } from "next/server";
import { bearerMatches } from "@/lib/security/secret";
import { readStoreWebhookSecret, storeWebhookKey } from "@/lib/store/webhook-key";
import { sendStoreWebhook } from "@/lib/store/webhook-transport";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import type { Database } from "@/lib/supabase/database.types";

type ClaimedWebhook = Database["public"]["Functions"]["claim_store_webhooks"]["Returns"][number];
const logFailure = (message: string, code: string) => console.error(JSON.stringify({ level: 50, msg: message, code }));

export async function POST(request: Request) {
  if (!bearerMatches(request.headers.get("authorization"), process.env.CRON_SECRET)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const key = storeWebhookKey();
  const admin = createSupabaseAdminClient();
  if (!key || !admin) return NextResponse.json({ error: "not_configured" }, { status: 503 });

  const started = performance.now();
  const { data, error } = await admin.rpc("claim_store_webhooks", { p_limit: 10 });
  if (error || !data) {
    logFailure("Store webhook worker claim failed", error?.code ?? "empty_result");
    await admin.rpc("record_heartbeat", { p_job: "store_webhooks", p_ok: false, p_error: "claim_unavailable" });
    return NextResponse.json({ error: "claim_unavailable" }, { status: 503 });
  }
  const results = await Promise.all(data.map(async (delivery: ClaimedWebhook) => {
    try {
      const secret = readStoreWebhookSecret(key, delivery.store_id, delivery.endpoint_id, delivery.secret_box);
      const outcome = secret ? await sendStoreWebhook({ url: delivery.endpoint_url, body: JSON.stringify(delivery.event), secret })
        : { ok: false as const, status: null, error: "invalid_secret" };
      const finished = await admin.rpc("finish_store_webhook", { p_delivery_id: delivery.delivery_id, p_lease_id: delivery.lease_id,
        p_http_status: outcome.status, p_error: outcome.ok ? null : outcome.error });
      if (finished.error || finished.data !== true) return "unconfirmed";
      return outcome.ok ? "delivered" : "failed";
    } catch (error) {
      logFailure("Store webhook worker attempt failed", error instanceof Error ? error.name : "unknown");
      return "unconfirmed";
    }
  }));
  const summary = { claimed: results.length, delivered: results.filter(value => value === "delivered").length,
    failed: results.filter(value => value === "failed").length, unconfirmed: results.filter(value => value === "unconfirmed").length };
  // Overdue installments are queued here once each and delivered on the next run.
  const overdue = await admin.rpc("enqueue_overdue_store_webhooks", { p_limit: 200 });
  const heartbeat = await admin.rpc("record_heartbeat", { p_job: "store_webhooks", p_ok: summary.unconfirmed === 0 && !overdue.error,
    p_error: summary.unconfirmed ? "delivery_unconfirmed" : overdue.error ? "overdue_unavailable" : undefined,
    p_details: { ...summary, duration_ms: Math.floor(performance.now() - started) } });
  if (heartbeat.error) logFailure("Store webhook worker heartbeat failed", heartbeat.error.code ?? "unknown");
  return NextResponse.json(summary, { status: summary.unconfirmed || overdue.error || heartbeat.error ? 503 : 200 });
}
