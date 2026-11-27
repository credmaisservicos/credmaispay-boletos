import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

const count = z.int().nonnegative();
const goals = z.object({ sales_cents: count, decided: count, approved: count,
  target_sales_cents: z.int().positive().nullable(), target_approval_bps: z.int().min(0).max(10000).nullable() });
const monthly = /^(?!0000)\d{4}-(0[1-9]|1[0-2])$/;

export function readGoalMonth(requested: unknown, today: string) {
  const current = today.slice(0, 7);
  const month = requested === undefined ? current : typeof requested === "string" && monthly.test(requested) ? requested : "";
  return { month, current, day: `${month}-01`, valid: Boolean(month) };
}

export async function loadUnitGoals(client: SupabaseClient, month: ReturnType<typeof readGoalMonth>) {
  if (!month.valid) return null;
  try {
    const { data, error } = await client.rpc("store_unit_goals", { p_month: month.day });
    const parsed = goals.safeParse(data);
    if (!error && parsed.success && parsed.data.approved <= parsed.data.decided) return parsed.data;
  } catch { /* No goal should be edited without the confirmed period and state. */ }
  return null;
}
