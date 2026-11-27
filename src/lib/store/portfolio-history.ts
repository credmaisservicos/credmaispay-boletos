import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

const cents = z.int().nonnegative();
const position = z.object({ open_cents: cents, overdue_cents: cents, late_customers: cents });
const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-01$/);
const known = position.extend({ month, captured_at: z.string().refine(value => Number.isFinite(Date.parse(value))) });
const gap = z.object({ month, captured_at: z.null(), open_cents: z.null(), overdue_cents: z.null(), late_customers: z.null() });
const history = z.object({ current: position, months: z.array(z.union([known, gap])).length(12) });

export async function loadPortfolioHistory(client: SupabaseClient) {
  try {
    const { data, error } = await client.rpc("store_portfolio_history");
    if (error) return null;
    const value = history.safeParse(data);
    if (value.success && new Set(value.data.months.map(row => row.month)).size === 12) return value.data;
  } catch { /* Leave the report available if the monthly record cannot be loaded. */ }
  return null;
}
