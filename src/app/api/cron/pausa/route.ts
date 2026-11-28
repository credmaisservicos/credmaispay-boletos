import { heartbeatWriteError } from "@/lib/health";
import { readBoundedText } from "@/lib/http/bounded-body";
import { bearerMatches } from "@/lib/security/secret";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export async function POST(request: Request) {
  if (!bearerMatches(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }

  const command = await readBoundedText(request, 16).catch(() => "");
  if (command !== "pause" && command !== "resume") {
    return Response.json({ error: "invalid_command" }, { status: 400 });
  }

  const admin = createSupabaseAdminClient();
  if (!admin) return Response.json({ error: "not_configured" }, { status: 503 });
  const paused = command === "pause";
  const error = await heartbeatWriteError(() => admin.rpc("record_heartbeat", {
    p_job: "cron_pause", p_ok: true, p_details: { paused },
  }));
  if (error) return Response.json({ error: "heartbeat_persistence_failed" }, { status: 503 });
  return Response.json({ paused });
}
