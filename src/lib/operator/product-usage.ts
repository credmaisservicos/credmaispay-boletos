import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

const count = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const duration = z.object({ samples: count, p50: count, p90: count });
const usage = z.object({
  counts: z.record(z.string(), count),
  timings: z.record(z.string(), duration),
  contract_counts: z.object({ offered: count, accepted: count }).refine(value => value.accepted <= value.offered),
  adoption: z.object({ rollout: z.enum(["off", "pilot", "on"]), enabled_units: count, events_units: count }).nullable(),
  inactive_units: count,
});

export async function loadProductUsage(client: SupabaseClient, period: { from: string; to: string }, storeId: string | null) {
  try {
    const { data, error } = await client.rpc("operator_product_usage", { p_from: period.from, p_to: period.to, p_store_id: storeId });
    if (error) return null;
    const parsed = usage.safeParse(data);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
