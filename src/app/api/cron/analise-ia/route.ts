import { NextResponse } from "next/server";
import Anthropic from "@anthropic-ai/sdk";
import { AI_REVIEW_MODEL, aiCreditOpinion } from "@/lib/ai/credit-review";
import { logger } from "@/lib/logger";
import { bearerMatches } from "@/lib/security/secret";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

const BATCH = 3;

/**
 * Authenticated cron worker (every minute, only when ANTHROPIC_API_KEY is set). Writes the AI opinion for new
 * submitted applications, then asks the database to approve the easy cases; the database checks every rule again
 * and the switch an admin controls. The AI never rejects: those stay in the queue for a person.
 */
export async function POST(request: Request) {
  if (!bearerMatches(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const admin = createSupabaseAdminClient();
  if (!admin || !process.env.ANTHROPIC_API_KEY) return NextResponse.json({ error: "not_configured" }, { status: 503 });

  const { data: pending, error } = await admin.from("applications").select("id, store_id, application_ai_reviews(application_id)")
    .eq("status", "submitted").order("submitted_at", { ascending: true }).limit(50);
  if (error) return NextResponse.json({ error: "query_failed" }, { status: 500 });
  // application_ai_reviews is keyed by application_id, so PostgREST embeds it as one object (or null), not a list.
  // Treating the object as "no review" re-sent reviewed applications to the AI every minute (paid each time).
  const hasReview = (embedded: unknown) => Array.isArray(embedded) ? embedded.length > 0 : Boolean(embedded);
  const todo = (pending ?? []).filter((row) => !hasReview(row.application_ai_reviews)).slice(0, BATCH);

  let reviewed = 0, approved = 0, failed = 0;
  for (const row of todo) {
    try {
      const { data: input } = await admin.rpc("ai_review_input", { p_application_id: row.id });
      if (!input) continue;
      // No usable answer (refusal, cut off, invalid JSON): recorded once so it is not paid for again every minute.
      const opinion = await aiCreditOpinion(input)
        ?? { recommendation: "unavailable" as const, summary: "A IA não conseguiu dar um parecer para esta ficha.", points: [] };
      const { error: insertError } = await admin.from("application_ai_reviews").insert({
        application_id: row.id, store_id: row.store_id, recommendation: opinion.recommendation,
        summary: opinion.summary, points: opinion.points, model: AI_REVIEW_MODEL,
      });
      if (insertError) { failed++; continue; }
      reviewed++;
      if (opinion.recommendation !== "approve") continue;
      const { data: result } = await admin.rpc("auto_approve_application", { p_application_id: row.id });
      if (result === "approved") approved++;
    } catch (caught) {
      failed++;
      logger.warn({ application: row.id, status: caught instanceof Anthropic.APIError ? caught.status : undefined }, "ai review failed");
    }
  }
  await admin.rpc("record_heartbeat", { p_job: "analise_ia", p_ok: failed === 0, p_error: failed ? "falhas_no_parecer" : null, p_details: { reviewed, approved, failed } });
  return NextResponse.json({ ok: true, reviewed, approved, failed });
}
