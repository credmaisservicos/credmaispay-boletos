import "server-only";
import { requireRole } from "@/lib/auth/access";
import { fieldGoalMonth } from "@/lib/field-goal-results.mjs";
import { previousFieldMonth } from "@/lib/panel-completion.mjs";
import type { FieldGoal } from "@/lib/customer-field-modules-data";

export type FieldGoalResult = FieldGoal & {
  proposals: number; sales: number; sales_cents: number; uncontacted_14d: number;
  sales_target_cents?: number | null; max_delinquency_bps?: number | null;
  due_installments?: number; overdue_installments?: number; delinquency_bps?: number | null;
};
export type FieldGoalResults = {
  month: string;
  me: { id: string; kind: "coordinator" | "seller" };
  members: { id: string; name: string }[];
  items: FieldGoalResult[];
};

export async function loadFieldGoalResults(requestedMonth?: string) {
  const { client } = await requireRole(["field_agent"]);
  const month = fieldGoalMonth(requestedMonth);
  const previousMonth=previousFieldMonth(month);
  const [current,previous]=await Promise.all([client.rpc("field_goal_results",{p_month:`${month}-01`}),previousMonth>="2020-01" ? client.rpc("field_goal_results",{p_month:`${previousMonth}-01`}) : Promise.resolve({data:null,error:null})]);
  return { month, previousMonth, results: !current.error && current.data ? current.data as FieldGoalResults : null, previousResults: !previous.error && previous.data ? previous.data as FieldGoalResults : null };
}
