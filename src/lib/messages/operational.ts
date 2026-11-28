import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { logger } from "@/lib/logger";
import { deliveryOutcome, type MessageDelivery } from "@/lib/messages/delivery";

export type DeliveryClaim<T> = { delivery_id: string; delivery_token: string; payload: T };

export async function beginOperationalDelivery(client: SupabaseClient, claim: DeliveryClaim<unknown>) {
  const { data, error } = await client.rpc("begin_operational_delivery", { p_id: claim.delivery_id, p_token: claim.delivery_token });
  if (error) logger.error({ delivery: claim.delivery_id, code: error.code }, "Operational delivery start not confirmed");
  return !error && data === true;
}

export async function finishOperationalDelivery(client: SupabaseClient, claim: DeliveryClaim<unknown>, channels: MessageDelivery) {
  const outcome = deliveryOutcome(channels);
  const { data, error } = await client.rpc("finish_operational_delivery", {
    p_id: claim.delivery_id, p_token: claim.delivery_token, p_outcome: outcome, p_channels: channels,
    p_error: outcome === "sent" ? null : outcome === "unknown" ? "provider_unknown"
      : channels.email === "skipped" && channels.whatsapp === "skipped" ? "no_recipient" : "provider_rejected",
  });
  // A failed state write cannot turn a possibly accepted request into a retryable failure.
  if (error || data !== true) logger.error({ delivery: claim.delivery_id, code: error?.code ?? "stale_claim" }, "Operational delivery state not confirmed");
  return !error && data === true;
}
