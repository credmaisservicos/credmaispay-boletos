import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { readOperatorBalance } from "@/lib/operator-modules-balance";
import { storeFilterDay } from "@/lib/store/list-filters";

const cents = z.int().nonnegative();
const day = z.string().refine(value => Boolean(storeFilterDay(value)));
const history = z.object({ observed_count: cents, observed_cents: cents, on_time_cents: cents });
const horizon = z.object({ through_on: day, scheduled_cents: cents, estimated_cents: cents.nullable(),
  payouts_dated_cents: cents, payouts_undated_cents: cents, expenses_undated_cents: cents });
const report = z.object({
  as_of: day, history_from: day, history_to: day,
  history: z.tuple([history.extend({ kind: z.literal("installment") }), history.extend({ kind: z.literal("agreement") })]),
  horizons: z.tuple([horizon.extend({ days: z.literal(7) }), horizon.extend({ days: z.literal(30) })]),
});

export type TreasuryHorizons = z.infer<typeof report>;
export type TreasuryBalance = Awaited<ReturnType<typeof readOperatorBalance>>;

export async function loadTreasuryHorizons(client: SupabaseClient): Promise<TreasuryHorizons | null> {
  try {
    const { data, error } = await client.rpc("operator_treasury_horizons");
    if (error) return null;
    const parsed = report.safeParse(data);
    if (!parsed.success) return null;
    const projection = parsed.data;
    if (projection.history_from > projection.history_to || projection.history_to >= projection.as_of
      || projection.history.some(row => row.on_time_cents > row.observed_cents)
      || projection.horizons.some(row => Date.parse(row.through_on) - Date.parse(projection.as_of) !== row.days * 86_400_000
        || (row.estimated_cents !== null && row.estimated_cents > row.scheduled_cents))) return null;
    return projection;
  } catch {
    return null;
  }
}

export function projectedHeadroom(balance: TreasuryBalance, row: TreasuryHorizons["horizons"][number]): number | null {
  if (balance.status !== "available" || balance.environment !== "production" || row.estimated_cents === null) return null;
  const headroom = BigInt(balance.cents) + BigInt(row.estimated_cents) - BigInt(row.payouts_dated_cents)
    - BigInt(row.payouts_undated_cents) - BigInt(row.expenses_undated_cents);
  const value = Number(headroom);
  return Number.isSafeInteger(value) ? value : null;
}
