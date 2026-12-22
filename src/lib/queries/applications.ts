import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { PaymentFrequency } from "@/lib/billing/payment-terms";
import { selectAllPages, selectByIds } from "@/lib/queries/batch";

export type ApplicationListRow = {
  id: string;
  protocol: string;
  status: string;
  store_id: string;
  customer_id: string;
  created_by?: string;
  proposed_sale_amount_cents: number;
  proposed_installment_count: number;
  proposed_installment_cents: number;
  proposed_payment_frequency: PaymentFrequency;
  origin?: "store" | "online_form" | string | null;
  sale_description: string | null;
  customer_waiting: boolean;
  archived_at?: string | null;
  discarded_at?: string | null;
  submitted_at: string | null;
  created_at: string;
};

export async function loadApplicationRows(client: SupabaseClient, options: {
  storeId?: string;
  statuses?: string[];
  ascending?: boolean;
  limit?: number;
  waitingFirst?: boolean;
  managementState?: "active" | "archived" | "discarded";
  /** Search in the database (not only in the loaded page): customer name, CPF digits or protocol. */
  search?: string;
} = {}) {
  const limit = options.limit ?? 500;
  const term = searchTerm(options.search);
  let filter = "";
  if (term) {
    let customers = client.from("customers").select("id").limit(200);
    if (options.storeId) customers = customers.eq("store_id", options.storeId);
    customers = customers.or(term.digits.length >= 3 ? `full_name.ilike.*${term.text}*,cpf.like.*${term.digits}*` : `full_name.ilike.*${term.text}*`);
    const { data: matches, error: customerSearchError } = await customers;
    // A failed customer lookup must not degrade a name/CPF search into a
    // protocol-only search, which would make the screen look complete while
    // silently dropping matching customers.
    if (customerSearchError) {
      return { rows: [], customers: new Map<string, string>(), customerCpfs: new Map<string, string>(), stores: new Map<string, string>(), error: customerSearchError };
    }
    const ids = (matches ?? []).map((row) => row.id);
    filter = ids.length ? `protocol.ilike.*${term.text}*,customer_id.in.(${ids.join(",")})` : `protocol.ilike.*${term.text}*`;
  }
  const build = () => {
    let query = client.from("applications")
      .select("id, protocol, status, store_id, customer_id, created_by, proposed_sale_amount_cents, proposed_installment_count, proposed_installment_cents, proposed_payment_frequency, sale_description, customer_waiting, submitted_at, created_at, archived_at, discarded_at");
    if (options.waitingFirst) query = query.order("customer_waiting", { ascending: false });
    query = query.order("created_at", { ascending: options.ascending ?? false }).order("id");
    if (options.storeId) query = query.eq("store_id", options.storeId);
    if (options.managementState === "active") query = query.is("archived_at", null).is("discarded_at", null);
    if (options.managementState === "archived") query = query.not("archived_at", "is", null);
    if (options.managementState === "discarded") query = query.not("discarded_at", "is", null);
    if (options.statuses?.length) query = query.in("status", options.statuses);
    return filter ? query.or(filter) : query;
  };
  // The API returns at most 1000 rows per request: larger limits are read page by page.
  const { data, error } = limit <= 1000 ? await build().limit(limit) : await selectAllPages((from, to) => build().range(from, Math.min(to, limit - 1)), limit);
  if (error || !data?.length) return { rows: error ? [] : (data ?? []) as ApplicationListRow[], customers: new Map<string, string>(), customerCpfs: new Map<string, string>(), stores: new Map<string, string>(), error };

  const customerIds = [...new Set(data.map((row) => row.customer_id))];
  const storeIds = [...new Set(data.map((row) => row.store_id))];
  const [customerResult, storeResult] = await Promise.all([
    selectByIds<{ id: string; full_name: string; cpf: string }>(client, "customers", "id, full_name, cpf", customerIds),
    selectByIds<{ id: string; name: string }>(client, "stores", "id, name", storeIds),
  ]);

  const metadataError = customerResult.error ?? storeResult.error;
  return {
    rows: metadataError ? [] : data as ApplicationListRow[],
    customers: metadataError ? new Map<string, string>() : new Map(customerResult.data.map((row) => [row.id, row.full_name])),
    customerCpfs: metadataError ? new Map<string, string>() : new Map(customerResult.data.map((row) => [row.id, row.cpf])),
    stores: metadataError ? new Map<string, string>() : new Map(storeResult.data.map((row) => [row.id, row.name])),
    error: metadataError,
  };
}

/** Latest approval validity (valid_until) per approved application. Expired approvals keep status "approved". */
export async function loadApprovalValidity(client: SupabaseClient, applicationIds: string[]) {
  const { data, error } = await selectByIds<{ application_id: string; valid_until: string; created_at: string }>(
    client, "application_decisions", "application_id, valid_until, created_at", applicationIds, "application_id", { action: "approved" },
  );
  const validUntil = new Map<string, string>();
  for (const approval of [...data].sort((a, b) => b.created_at.localeCompare(a.created_at))) {
    if (!validUntil.has(approval.application_id)) validUntil.set(approval.application_id, approval.valid_until);
  }
  return { validUntil, error };
}

/** Text safe to embed in a PostgREST `or` filter (no separators or wildcards from the user). */
export function searchTerm(raw: string | undefined) {
  const text = (raw ?? "").trim().slice(0, 100).replace(/[,()*%\\:."'[\]{}]/g, " ").replace(/\s+/g, " ").trim();
  if (!text) return null;
  return { text, digits: text.replace(/\D/g, "") };
}

export const APPLICATION_PAGE_SIZE = 50;

export type ApplicationRequestListArgs = {
  p_page?: number;
  p_operator?: boolean;
  p_store_id?: string | null;
  p_query?: string;
  p_statuses?: string[] | null;
  p_management?: "active" | "archived" | "discarded";
  p_from?: string | null;
  p_to?: string | null;
  p_min?: number | null;
  p_max?: number | null;
  p_author?: string | null;
  p_waiting?: boolean;
  p_order?: "recentes" | "antigas" | "cliente" | "valor";
  p_pending_contract?: boolean;
  p_export?: boolean;
  p_ids?: string[] | null;
};

type ApplicationRequestListItem = ApplicationListRow & {
  customer_name: string | null;
  cpf: string | null;
  store_name: string | null;
  valid_until: string | null;
  display_status: string;
  sale_status: string | null;
  entry_cents: number | null;
  entry_status: string | null;
  entry_charge_method: string | null;
  contract_status: string | null;
  assigned_to: string | null;
  analyst_name: string | null;
};

type Funnel = [number, number, number, number];
type ApplicationRequestList = {
  items: ApplicationRequestListItem[];
  count: number;
  page: number;
  status_counts: Record<string, number>;
  waiting_count: number;
  first_open_id: string | null;
  store_name: string | null;
  current_funnel: Funnel;
  previous_funnel: Funnel;
  daily: Record<string, number>;
  store_rates: { id: string; name: string; sent: number; approved: number }[];
};

const emptyRequestList: ApplicationRequestList = {
  items: [], count: 0, page: 1, status_counts: {}, waiting_count: 0, first_open_id: null, store_name: null,
  current_funnel: [0, 0, 0, 0], previous_funnel: [0, 0, 0, 0], daily: {}, store_rates: [],
};

export async function loadApplicationRequestList(client: SupabaseClient, args: ApplicationRequestListArgs) {
  const { data, error } = await client.rpc("application_request_list", args);
  const result = data as ApplicationRequestList | null;
  if (error || !result || !Array.isArray(result.items) || !Number.isSafeInteger(result.count) || result.count < 0) {
    return { ...emptyRequestList, error: error ?? { message: "Invalid application request list" } };
  }
  return { ...result, error: null };
}

export function requestGroupCount(counts: Record<string, number>, statuses: string[] | null) {
  return (statuses ? statuses.map(status => counts[status] ?? 0) : Object.values(counts)).reduce((total, count) => total + count, 0);
}
