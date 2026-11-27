import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { shiftDay } from "@/lib/store/daily-cash";
import { storeFilterDay } from "@/lib/store/list-filters";

const cents = z.int().nonnegative();
const amounts = z.object({ advances_cents: cents, fees_cents: cents, estimated_cents: cents, topups_cents: cents, unknown_fees: cents });
const forecast = z.object({
  can_advances: z.boolean(), can_fees: z.boolean(), can_topups: z.boolean(),
  undated_advances_cents: cents.nullable(), overdue_fees_cents: cents.nullable(),
  days: z.array(amounts.extend({ day: z.string().refine(value => Boolean(storeFilterDay(value))) })),
});
type ForecastDay = z.infer<typeof forecast>["days"][number];

export function readForecastPeriod(params: { de?: unknown; ate?: unknown }, today: string) {
  const limit = shiftDay(today, 90);
  if (params.de === undefined && params.ate === undefined) return { from: today, to: shiftDay(today, 30), limit, valid: true };
  const from = storeFilterDay(typeof params.de === "string" ? params.de : undefined);
  const to = storeFilterDay(typeof params.ate === "string" ? params.ate : undefined);
  return { from, to, limit, valid: Boolean(from && to && from <= to && from >= today && to <= limit) };
}

export async function loadCashForecast(client: SupabaseClient, period: ReturnType<typeof readForecastPeriod>) {
  if (!period.valid) return null;
  const { data, error } = await client.rpc("store_cash_forecast", { p_from: period.from, p_to: period.to });
  const value = forecast.safeParse(data);
  if (error || !value.success) return null;
  if (value.data.days.some(row => row.day < period.from || row.day > period.to) || new Set(value.data.days.map(row => row.day)).size !== value.data.days.length) return null;
  return value.data;
}

function monday(day: string) {
  const weekday = new Date(`${day}T12:00:00Z`).getUTCDay();
  return shiftDay(day, -((weekday + 6) % 7));
}

export function forecastBuckets(days: ForecastDay[], period: { from: string; to: string }, weekly: boolean) {
  const grouped = new Map<string, Omit<ForecastDay, "day"> & { from: string; to: string }>();
  for (const row of days) {
    const first = weekly ? monday(row.day) : row.day;
    const last = weekly ? shiftDay(first, 6) : first;
    const next = grouped.get(first) ?? { from: first < period.from ? period.from : first, to: last > period.to ? period.to : last,
      advances_cents: 0, fees_cents: 0, estimated_cents: 0, topups_cents: 0, unknown_fees: 0 };
    for (const key of ["advances_cents", "fees_cents", "estimated_cents", "topups_cents", "unknown_fees"] as const) next[key] += row[key];
    grouped.set(first, next);
  }
  return [...grouped.values()].sort((a, b) => a.from.localeCompare(b.from));
}
