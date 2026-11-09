import "server-only";
import { requireRole } from "@/lib/auth/access";
import { fieldGoalMonth } from "@/lib/field-goal-results.mjs";
import type { FieldGoal } from "@/lib/customer-field-modules-data";

export type FieldGoalResult = FieldGoal & { proposals: number; sales: number; sales_cents: number };
export type FieldGoalResults = {
  month: string;
  me: { id: string; kind: "coordinator" | "seller" };
  members: { id: string; name: string }[];
  items: FieldGoalResult[];
};

export async function loadFieldGoalResults(requestedMonth?: string) {
  const { client } = await requireRole(["field_agent"]);
  const month = fieldGoalMonth(requestedMonth);
  const { data, error } = await client.rpc("field_goal_results", { p_month: `${month}-01` });
  return { month, results: !error && data ? data as FieldGoalResults : null };
}
