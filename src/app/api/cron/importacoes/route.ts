import { NextResponse } from "next/server";
import { z } from "zod";
import { bearerMatches } from "@/lib/security/secret";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

const resultSchema = z.discriminatedUnion("status", [z.object({ status: z.literal("idle") }),
  z.object({ status: z.enum(["running", "completed", "failed"]), processed_rows: z.number().int().min(0).max(500) })]);

export async function POST(request: Request) {
  if (!bearerMatches(request.headers.get("authorization"), process.env.CRON_SECRET)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const admin = createSupabaseAdminClient();
  if (!admin) return NextResponse.json({ error: "not_configured" }, { status: 503 });

  const started = performance.now();
  const summary = { batches: 0, processed: 0, completed: 0, failed: 0 };
  let unavailable = false;
  for (let batch = 0; batch < 5 && performance.now() - started < 40_000; batch += 1) {
    const { data, error } = await admin.rpc("process_store_bulk_import_batch");
    const result = resultSchema.safeParse(data);
    if (error || !result.success) { unavailable = true; break; }
    if (result.data.status === "idle") break;
    summary.batches += 1;
    summary.processed += result.data.processed_rows;
    summary.completed += Number(result.data.status === "completed");
    summary.failed += Number(result.data.status === "failed");
  }
  const { error } = await admin.rpc("record_heartbeat", { p_job: "importacoes", p_ok: !unavailable,
    p_error: unavailable ? "import_worker_unavailable" : undefined,
    p_details: { ...summary, duration_ms: Math.floor(performance.now() - started) } });
  return NextResponse.json({ ...summary, ...(unavailable || error ? { error: "import_worker_unavailable" } : {}) }, { status: unavailable || error ? 503 : 200 });
}
