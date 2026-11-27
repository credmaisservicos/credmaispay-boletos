import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { readPortfolioFilter } from "./portfolio-report";

const count = z.int().nonnegative();
const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-01$/);
const movement = z.object({ source_bucket: z.int().min(0).max(5), destination_bucket: z.int().min(0).max(6),
  item_count: z.int().positive(), opening_cents: count });
const report = z.object({ months: z.array(z.object({ previous_month: month, next_month: month, unit_count: count,
  transitions: z.array(movement) })).length(11) });

export async function loadRollRate(client: SupabaseClient, filters: ReturnType<typeof readPortfolioFilter>) {
  if (!filters.valid) return null;
  try {
    const { data, error } = await client.rpc("operator_portfolio_roll_rate", { p_store_id: filters.store, p_segment: filters.segment });
    const parsed = report.safeParse(data);
    if (!error && parsed.success && parsed.data.months.every(period => period.unit_count > 0 || period.transitions.length === 0)) return parsed.data;
  } catch { /* The snapshot report is independent of the portfolio and financial report. */ }
  return null;
}

export function rollRateRows(rows: z.infer<typeof movement>[]) {
  const baseByBucket = new Map<number, number>();
  for (const row of rows) baseByBucket.set(row.source_bucket, (baseByBucket.get(row.source_bucket) ?? 0) + row.item_count);
  return rows.map(row => ({ ...row, share: row.item_count / (baseByBucket.get(row.source_bucket) ?? row.item_count) }));
}
