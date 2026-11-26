import type { SupabaseClient } from "@supabase/supabase-js";
import { analyzeCapacity, CAPACITY_POLICY, isExpenseCategory, type Adjustment, type CapacityInput, type CapacityResult, type Frequency, type StatementLine } from "@/lib/capacity/analyze";

export type StatementRun = { documentId: string; months: string[]; status: string; lineCount: number; truncated: boolean; attempts: number; summary: string | null; source: string | null; ocrError: string | null };
export type LoadedCapacity = { input: CapacityInput; documentIds: string[]; runs: StatementRun[]; adjustments: (Adjustment & { id: string })[] };

/** Gathers the stored evidence of an application. The client decides who may read: operator session or service role. */
export async function loadCapacity(client: SupabaseClient, applicationId: string): Promise<LoadedCapacity | null> {
  const { data: application } = await client.from("applications")
    .select("customer_id, proposed_installment_cents, proposed_installment_count, proposed_payment_frequency, proposed_first_due_on").eq("id", applicationId).maybeSingle();
  if (!application) return null;
  const [{ data: customer }, { data: documents }, { data: declared }, { data: adjustments }, { data: runs }, { data: commitment }] = await Promise.all([
    client.from("customers").select("full_name, monthly_income_cents").eq("id", application.customer_id).maybeSingle(),
    client.from("application_documents").select("id, statement_month, additional_statement_months").eq("application_id", applicationId).eq("active", true).eq("document_type", "bank_statement").order("statement_month"),
    client.from("application_declared_expenses").select("category, monthly_cents").eq("application_id", applicationId),
    client.from("application_capacity_adjustments").select("id, target_type, target_key, category, monthly_cents, reason, created_at").eq("application_id", applicationId).order("created_at"),
    client.from("application_statement_runs").select("document_id, status, line_count, truncated, attempts, summary, source, ocr_error").eq("application_id", applicationId),
    client.rpc("application_income_commitment", { p_application_id: applicationId }),
  ]);
  const documentIds = (documents ?? []).map((row) => row.id as string);
  const { data: lineRows } = documentIds.length
    ? await client.from("application_statement_lines").select("id, document_id, page, occurred_on, amount_cents, direction, counterparty, description").in("document_id", documentIds).order("occurred_on").limit(2000)
    : { data: [] };
  const monthsOf = new Map<string, string[]>((documents ?? []).map((row) => [row.id, row.statement_month ? [row.statement_month, ...(row.additional_statement_months ?? [])] : []]));
  const runList: StatementRun[] = (runs ?? []).filter((row) => monthsOf.has(row.document_id)).map((row) => ({
    documentId: row.document_id, months: monthsOf.get(row.document_id) ?? [], status: row.status, lineCount: Number(row.line_count), truncated: Boolean(row.truncated), attempts: Number(row.attempts), summary: row.summary, source: row.source ?? null, ocrError: row.ocr_error ?? null,
  }));
  const finished = new Set(runList.filter((run) => run.status === "done" || run.status === "unavailable" || (run.status === "failed" && run.attempts >= 3)).map((run) => run.documentId));
  const adjustmentList = (adjustments ?? []).map((row) => ({
    id: row.id as string, targetType: row.target_type as Adjustment["targetType"], targetKey: row.target_key as string, category: row.category as string,
    monthlyCents: row.monthly_cents === null ? null : Number(row.monthly_cents), reason: row.reason as string, createdAt: row.created_at as string,
  }));
  const frequency = application.proposed_payment_frequency as Frequency;
  const input: CapacityInput = {
    lines: (lineRows ?? []).map((row): StatementLine => ({
      id: row.id, documentId: row.document_id, page: row.page, occurredOn: row.occurred_on, amountCents: Number(row.amount_cents), direction: row.direction, counterparty: row.counterparty, description: row.description,
    })),
    statementMonths: [...monthsOf.values()].flat(),
    declaredIncomeCents: customer?.monthly_income_cents === null || customer?.monthly_income_cents === undefined ? null : Number(customer.monthly_income_cents),
    declaredExpenses: (declared ?? []).flatMap((row) => isExpenseCategory(row.category) ? [{ category: row.category, monthlyCents: Number(row.monthly_cents) }] : []),
    internalMonthlyCents: Math.max(0, Number((commitment as { other_monthly_cents?: number } | null)?.other_monthly_cents ?? 0)),
    customerName: customer?.full_name ?? "",
    adjustments: adjustmentList,
    proposal: application.proposed_first_due_on && ["monthly", "weekly", "fortnightly"].includes(frequency)
      ? { firstDueOn: application.proposed_first_due_on, frequency, count: Number(application.proposed_installment_count), installmentCents: Number(application.proposed_installment_cents) } : null,
    extractionPending: documentIds.some((id) => !finished.has(id)),
    extractionTruncated: runList.some((run) => run.truncated),
  };
  return { input, documentIds, runs: runList, adjustments: adjustmentList };
}

/** Records a new version when the documents, policy or outcome changed (the database ignores an identical one). Service role client. */
export async function saveCapacitySnapshot(admin: SupabaseClient, applicationId: string, documentIds: string[], result: CapacityResult) {
  // Lines stay in their own table; the snapshot keeps the numbers and the main groups.
  const { lines: _lines, ...rest } = result;
  void _lines;
  const { error } = await admin.rpc("save_capacity_snapshot", {
    p_application_id: applicationId, p_policy: CAPACITY_POLICY.version, p_status: result.status, p_document_ids: [...documentIds].sort(),
    p_income: result.incomeCents, p_expenses: result.expensesCents, p_surplus: result.surplusCents, p_cap: result.capCents,
    p_result: { ...rest, groups: rest.groups.slice(0, 40) },
  });
  return !error;
}

export async function refreshCapacitySnapshot(admin: SupabaseClient, applicationId: string) {
  const loaded = await loadCapacity(admin, applicationId);
  if (!loaded) return null;
  const result = analyzeCapacity(loaded.input);
  await saveCapacitySnapshot(admin, applicationId, loaded.documentIds, result);
  return result;
}
