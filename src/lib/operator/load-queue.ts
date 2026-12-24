import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import type { ApplicationListRow } from "@/lib/queries/applications";
import { selectByIds } from "@/lib/queries/batch";
/** Someone who pinged the request in the last 3 minutes is "looking at it". */
const VIEWER_WINDOW_MS = 3 * 60_000;

type QueuePage = {
  items: (ApplicationListRow & { item_type: "application" | "contract"; application_id: string; sale_id: string | null; contract_status: string | null; contract_identity_required: boolean; contract_stage: string | null; delivery_status: string | null; customer_name: string; store_name: string; assigned_to: string | null; recommendation: string | null; late: boolean })[];
  count: number;
  page: number;
  page_count: number;
  total_open: number;
  late_count: number;
  late_waiting_count: number;
  waiting_count: number;
  counts: Record<string, number>;
  open_counts: Record<string, number>;
};

type QueueFilters = { requestedPage: number; filter: string; rawQuery: string; storeFilter: string;
  minCents: number | null; maxCents: number | null; mine: boolean; order: string };

/** Loads the operator queue, then fetches related data only for the returned page. */
export async function loadOperatorQueue({ client, user, membership }: Awaited<ReturnType<typeof requireOperator>>,
  { requestedPage, filter, rawQuery, storeFilter, minCents, maxCents, mine, order }: QueueFilters) {
  const raw = client as unknown as SupabaseClient;
  const canCredit = operatorCan(membership.operator_role, "credit");
  const modeResult = canCredit ? await raw.rpc("operator_credit_mode") : { data: null, error: null };
  const singleMode = Boolean((modeResult?.data as { single?: boolean } | null)?.single);
  const [queueResult, { data: settings }, { data: savedFilters, error: savedFiltersError }, { data: team }] = await Promise.all([
    client.rpc("operator_analysis_queue", {
      p_page: Number.isInteger(requestedPage) ? Math.max(1, Math.min(1_000_000, requestedPage)) : 1,
      p_filter: filter, p_query: rawQuery, p_store: storeFilter || null, p_min: minCents, p_max: maxCents, p_mine: singleMode ? false : mine, p_order: order,
    }),
    raw.from("platform_settings").select("response_target_minutes,auto_assign_enabled").eq("singleton",true)
      .maybeSingle<{ response_target_minutes: number; auto_assign_enabled: boolean }>(),
    client.from("operator_saved_filters").select("id,name,query").eq("user_id",user.id).eq("page","fila").order("created_at",{ascending:false}).limit(10),
    client.from("user_memberships").select("user_id,display_name,operator_role").eq("role","operator").eq("active",true).limit(100),
  ]);
  const result = queueResult.error ? null : queueResult.data as QueuePage | null;
  const pageRows = result?.items ?? [], page = result?.page ?? 1;
  const counts = result?.counts ?? {}, openCounts = result?.open_counts ?? {};
  const autoAssign = Boolean(settings?.auto_assign_enabled);
  const operatorName = new Map((team ?? []).map(member => [member.user_id, member.display_name ?? `Operador ${member.user_id.slice(0, 4)}`]));
  const creditTeam = (team ?? []).filter(member => operatorCan(member.operator_role, "credit"));

  // The UI displays only the current page. Avoid fetching all decisions and stores for every filter change.
  const pageIds = pageRows.map(row => row.id);
  const [{ data: customerRows }, { data: applicationContexts }, { data: viewerRows },
    { data: visibleStores }, { data: creditPortfolios }, similarity,
  ] = await Promise.all([
    selectByIds<{id:string;full_name:string;cpf:string}>(client,"customers","id, full_name, cpf",pageRows.map(row=>row.customer_id)),
    selectByIds<{ id: string; operator_priority: boolean; buyer_company: { legal_name: string } | null }>(raw,"applications","id, operator_priority, buyer_company",pageIds),
    pageIds.length ? raw.from("application_viewers").select("application_id,user_id,seen_at").in("application_id", pageIds)
      .neq("user_id", user.id).gte("seen_at", new Date(Date.now() - VIEWER_WINDOW_MS).toISOString()).limit(200) : { data: [] },
    selectByIds<{id:string;name:string;phone:string|null}>(client,"stores","id, name, phone",pageRows.map(row=>row.store_id)),
    canCredit && pageRows.length ? client.rpc("store_credit_portfolios", { p_store_ids: [...new Set(pageRows.map(row => row.store_id))] }) : { data: null },
    canCredit && pageIds.length ? client.rpc("operator_customer_similarity_badges", { p_application_ids: pageIds }) : null,
  ]);
  const groupOf = new Map<string, string>();
  for (const row of (Array.isArray(similarity?.data) ? similarity.data as { application_id: string; group_id: string }[] : [])) {
    if (!groupOf.has(row.application_id)) groupOf.set(row.application_id, row.group_id);
  }
  const portfolioOf = new Map(((creditPortfolios ?? []) as { store_id: string; open_cents: number; limit_cents: number }[])
    .map(row => [row.store_id, row]));
  const storeById = new Map(visibleStores.map(store => [store.id, store]));
  const customerOf = new Map(customerRows.map(row => [row.id, row]));
  const contextOf = new Map(applicationContexts.map(row => [row.id, row]));
  const viewerOf = new Map<string, string>();
  for (const view of (viewerRows ?? []) as { application_id: string; user_id: string }[]) {
    if (!viewerOf.has(view.application_id)) viewerOf.set(view.application_id, operatorName.get(view.user_id) ?? "Alguém da equipe");
  }
  return { settings, savedFilters, savedFiltersError, result, pageRows, page, counts, openCounts, autoAssign, singleMode,
    operatorName, creditTeam, groupOf, similarityError: similarity?.error, portfolioOf, storeById, customerOf, contextOf, viewerOf };
}
