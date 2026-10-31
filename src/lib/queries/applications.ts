import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { PaymentFrequency } from "@/lib/billing/payment-terms";
import { selectByIds } from "@/lib/queries/batch";

export type ApplicationListRow = {
  id: string;
  protocol: string;
  status: string;
  store_id: string;
  customer_id: string;
  proposed_sale_amount_cents: number;
  proposed_installment_count: number;
  proposed_installment_cents: number;
  proposed_payment_frequency: PaymentFrequency;
  sale_description: string | null;
  customer_waiting: boolean;
  submitted_at: string | null;
  created_at: string;
};

export async function loadApplicationRows(client: SupabaseClient, options: {
  storeId?: string;
  statuses?: string[];
  ascending?: boolean;
  limit?: number;
  waitingFirst?: boolean;
} = {}) {
  let query = client.from("applications")
    .select("id, protocol, status, store_id, customer_id, proposed_sale_amount_cents, proposed_installment_count, proposed_installment_cents, proposed_payment_frequency, sale_description, customer_waiting, submitted_at, created_at")
    .limit(options.limit ?? 500);
  if (options.waitingFirst) query = query.order("customer_waiting", { ascending: false });
  query = query.order("created_at", { ascending: options.ascending ?? false });
  if (options.storeId) query = query.eq("store_id", options.storeId);
  if (options.statuses?.length) query = query.in("status", options.statuses);
  const { data, error } = await query;
  if (error || !data?.length) return { rows: (data ?? []) as ApplicationListRow[], customers: new Map<string, string>(), customerCpfs: new Map<string, string>(), stores: new Map<string, string>(), error };

  const customerIds = [...new Set(data.map((row) => row.customer_id))];
  const storeIds = [...new Set(data.map((row) => row.store_id))];
  const [customerResult, storeResult] = await Promise.all([
    selectByIds<{ id: string; full_name: string; cpf: string }>(client, "customers", "id, full_name, cpf", customerIds),
    selectByIds<{ id: string; name: string }>(client, "stores", "id, name", storeIds),
  ]);

  return {
    rows: data as ApplicationListRow[],
    customers: new Map(customerResult.data.map((row) => [row.id, row.full_name])),
    customerCpfs: new Map(customerResult.data.map((row) => [row.id, row.cpf])),
    stores: new Map(storeResult.data.map((row) => [row.id, row.name])),
    error: customerResult.error ?? storeResult.error,
  };
}
