import { NextResponse } from "next/server";
import { getBankConfig, verifyAsaasWebhook } from "@/lib/bank/asaas";
import { processAsaasWebhook } from "@/lib/bank/asaas-webhook";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { readBoundedJson, BodyTooLargeError } from "@/lib/http/bounded-body";
const text = (value: unknown) => typeof value === "string" && value.length > 0 && value.length <= 200 ? value : null;
const json = (body: unknown, init: { status?: number } = {}) => NextResponse.json(body, { ...init, headers: { "Cache-Control": "no-store" } });
const logPersistenceFailure = (code: string) => console.error(JSON.stringify({ level: 50, msg: "Asaas webhook persistence failed", code }));
export async function POST(request: Request) {
  const config = getBankConfig(), secret = process.env.ASAAS_WEBHOOK_TOKEN;
  if (!config || !secret) return json({ error: "not_configured" }, { status: 503 });
  if (!verifyAsaasWebhook(request.headers, secret, config.apiKey)) return json({ error: "unauthorized" }, { status: 401 });
  let body: Record<string, unknown>;
  try { const parsed = await readBoundedJson(request, 64_000); if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return json({ error: "invalid_event" }, { status: 400 }); body = parsed as Record<string, unknown>; }
  catch (error) { return json({ error: "invalid_body" }, { status: error instanceof BodyTooLargeError ? 413 : 400 }); }
  const rawEventId = text(body.id), type = text(body.event);
  const eventId = rawEventId && rawEventId.length <= 180 ? `${config.environment}:${rawEventId}` : null;
  const object = type?.startsWith("PAYMENT_") ? body.payment : type?.startsWith("TRANSFER_") ? body.transfer
    : type?.startsWith("PIX_AUTOMATIC_RECURRING_PAYMENT_INSTRUCTION_") ? body.paymentInstruction
    : type?.startsWith("PIX_AUTOMATIC_RECURRING_AUTHORIZATION_") ? body.authorization : null;
  const remoteId = object && typeof object === "object" ? text((object as Record<string, unknown>).id) : null;
  if (!type) return json({ error: "invalid_event" }, { status: 400 });
  // The account is subscribed to many more events than this app uses; a 4xx/5xx here would pause the sequential queue.
  if (!eventId || !remoteId || !/^[A-Za-z0-9_-]{1,120}$/.test(remoteId)) { console.warn(JSON.stringify({ level: 40, time: Date.now(), msg: "Asaas webhook event ignored", event: type.slice(0, 80) })); return json({ outcome: "ignored" }); }
  const admin = createSupabaseAdminClient();
  if (!admin) return json({ error: "not_configured" }, { status: 503 });
  if (process.env.ASAAS_WEBHOOK_QUEUE_ENABLED === "1") {
    if (!/^[A-Z][A-Z_0-9]{0,199}$/.test(type)) return json({ outcome: "ignored" });
    const reference = type.startsWith("PIX_AUTOMATIC_RECURRING_AUTHORIZATION_")
      ? text((object as Record<string, unknown>).contractId) : null;
    const { data, error } = await admin.rpc("enqueue_asaas_webhook", {
      p_environment: config.environment, p_event_id: eventId, p_event_type: type, p_remote_id: remoteId,
      p_contract_id: reference && /^[A-Za-z0-9:_-]{1,100}$/.test(reference) ? reference : null,
    });
    if (error || !data) {
      logPersistenceFailure(error?.code ?? "empty_result");
      return json({ error: "persistence_unavailable" }, { status: 503 });
    }
    return json({ outcome: data });
  }
  const { error: saveError } = await admin.from("asaas_webhook_log").upsert({ event_id: eventId, event_type: type, remote_id: remoteId }, { onConflict: "event_id", ignoreDuplicates: true });
  if (saveError) {
    logPersistenceFailure(saveError.code ?? "unknown");
    return json({ error: "persistence_unavailable" }, { status: 503 });
  }
  const { data: logged, error: logError } = await admin.from("asaas_webhook_log").select("*").eq("event_id", eventId).maybeSingle();
  if (logError || !logged) {
    logPersistenceFailure(logError?.code ?? "empty_result");
    return json({ error: "persistence_unavailable" }, { status: 503 });
  }
  if (logged.queued_at && logged.event_type === type && logged.remote_id === remoteId) {
    return json({ outcome: logged.processed_at ? "duplicate" : "queued" });
  }
  return processAsaasWebhook({ config, admin, eventId, type, remoteId, logged, body });
}
