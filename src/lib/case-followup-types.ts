import { CASE_DECISIONS, CASE_STATUSES } from "@/lib/case-followup.mjs";

export const caseStatus = (value: string) => (CASE_STATUSES as Record<string, string>)[value] ?? "Em acompanhamento";
export const caseDecision = (value: string) => (CASE_DECISIONS as Record<string, string>)[value] ?? "Aguardando análise";
export type CasePage<T> = { items: T[]; count: number };
export type CaseDecision = { id: string; outcome: string; reason: string; public_message: string; balance_cents: number; created_at: string };
export type CaseRenegotiation = { request_id: string; request_status: string; sale_id: string; application_id: string; sale_status: string; customer_name: string; created_at: string; total_cents: number; entry_cents: number; installments: number[]; current_balance_cents: number; decision: CaseDecision | null };
export type CaseCustomerDecision = { request_id: string; sale_id: string; created_at: string; total_cents: number; outcome: string | null; public_message: string | null; decided_at: string | null };
export type CaseAftersale = { id: string; sale_id: string; kind: string; status: string; scheduled_on: string | null; created_at: string; public_message: string | null; updated_at: string | null; protocol: string; product: string | null; store: string; notes?: string; application_id?: string; customer_name?: string };
export type CaseUpdate = { id: string; status: string; public_message: string | null; notes?: string; created_at: string };
