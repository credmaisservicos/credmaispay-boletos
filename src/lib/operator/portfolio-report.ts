import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { parseUnitId } from "@/lib/store/active-unit.mjs";
import { STORE_SEGMENTS } from "@/lib/store/registration";

export const PROVISION_LABELS = ["1–30 dias", "31–60 dias", "61–90 dias", "91–180 dias", "Mais de 180 dias"] as const;
const cents = z.int().nonnegative();
const bps = z.int().min(0).max(10000);
const policy = z.object({ version: z.int().positive(), rates_bps: z.array(bps).length(5),
  changed_at: z.string().refine(value => Number.isFinite(Date.parse(value))) });
const report = z.object({
  as_of: z.iso.date(), policy, history: z.array(policy).min(1),
  aging: z.array(z.object({ store_id: z.uuid(), store_name: z.string(), current_cents: cents, d1_30_cents: cents,
    d31_60_cents: cents, d61_90_cents: cents, d90_plus_cents: cents, overdue_count: cents })),
  buckets: z.array(z.object({ bucket: z.int().min(1).max(5), item_count: cents, amount_cents: cents, rate_bps: bps, provision_cents: cents })).length(5),
});

export function readPortfolioFilter(values: { loja?: unknown; segmento?: unknown }) {
  const store = typeof values.loja === "string" ? parseUnitId(values.loja) : null;
  const segment = typeof values.segmento === "string" && Object.hasOwn(STORE_SEGMENTS, values.segmento) ? values.segmento : null;
  return { store, segment, valid: (!values.loja || Boolean(store)) && (!values.segmento || Boolean(segment)) };
}

export async function loadPortfolioReport(client: SupabaseClient, filters: ReturnType<typeof readPortfolioFilter>) {
  if (!filters.valid) return null;
  try {
    const { data, error } = await client.rpc("operator_portfolio_report", { p_store_id: filters.store, p_segment: filters.segment });
    if (error) return null;
    const result = report.safeParse(data);
    if (result.success && result.data.history[0].version === result.data.policy.version
      && result.data.buckets.every((row, index) => row.bucket === index + 1 && row.rate_bps === result.data.policy.rates_bps[index])) return result.data;
  } catch { /* A failed portfolio read leaves the independent financial report available. */ }
  return null;
}

export const provisionPercent = (basisPoints: number) => (basisPoints / 10000).toLocaleString("pt-BR", { style: "percent", maximumFractionDigits: 2 });
