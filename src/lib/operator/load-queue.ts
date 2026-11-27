import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import type { ApplicationListRow } from "@/lib/queries/applications";
import { selectAllPages, selectByIds } from "@/lib/queries/batch";
import { loadOperatorStoreOptions } from "@/lib/queries/operator-stores";
import { todayInBrazil } from "@/lib/ui/labels";

/** Someone who pinged the request in the last 3 minutes is "looking at it". */
const VIEWER_WINDOW_MS = 3 * 60_000;

type QueuePage = {
  items: (ApplicationListRow & { customer_name: string; store_name: string; assigned_to: string | null; recommendation: string | null; late: boolean })[];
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

/** Loads the operator queue, then fetches related data only for the returned page and lanes. */
export async function loadOperatorQueue({ client, user, membership }: Awaited<ReturnType<typeof requireOperator>>,
  { requestedPage, filter, rawQuery, storeFilter, minCents, maxCents, mine, order }: QueueFilters) {
  const raw = client as unknown as SupabaseClient;
  const canCredit = operatorCan(membership.operator_role, "credit");
  const dayStart = `${todayInBrazil()}T00:00:00-03:00`;
  const [queueResult, { data: settings }, { data: storeList, error: storesError }, { data: savedFilters, error: savedFiltersError },
    { data: stats }, { data: autoRow }, { data: team }, { data: decidedToday, error: decisionsError }, { data: waitingApps },
  ] = await Promise.all([
    client.rpc("operator_analysis_queue", {
      p_page: Number.isInteger(requestedPage) ? Math.max(1, Math.min(1_000_000, requestedPage)) : 1,
      p_filter: filter, p_query: rawQuery, p_store: storeFilter || null, p_min: minCents, p_max: maxCents, p_mine: mine, p_order: order,
    }),
    client.from("platform_settings").select("hours_start,hours_end,hours_days,response_target_minutes,queue_paused_until,queue_pause_message").eq("singleton",true).maybeSingle(),
    loadOperatorStoreOptions(client),
    client.from("operator_saved_filters").select("id,name,query").eq("user_id",user.id).eq("page","fila").order("created_at",{ascending:false}).limit(10),
    client.rpc("analyst_stats"),
    raw.from("platform_settings").select("auto_assign_enabled").eq("singleton",true).maybeSingle(),
    client.from("user_memberships").select("user_id,display_name,operator_role").eq("role","operator").eq("active",true).limit(100),
    selectAllPages<{ application_id: string; operator_id: string; action: string; created_at: string }>((from, to) =>
      client.from("application_decisions").select("application_id,operator_id,action,created_at").gte("created_at", dayStart)
        .order("created_at").order("id").range(from, to), Infinity),
    client.from("applications").select("id,protocol,customer_id,store_id").eq("status","needs_information").order("submitted_at",{ascending:true}).limit(8),
  ]);
  const result = queueResult.error ? null : queueResult.data as QueuePage | null;
  const pageRows = result?.items ?? [], page = result?.page ?? 1;
  const counts = result?.counts ?? {}, openCounts = result?.open_counts ?? {};
  const autoAssign = Boolean((autoRow as { auto_assign_enabled?: boolean } | null)?.auto_assign_enabled);
  const operatorName = new Map((team ?? []).map(member => [member.user_id, member.display_name ?? `Operador ${member.user_id.slice(0, 4)}`]));
  const creditTeam = (team ?? []).filter(member => operatorCan(member.operator_role, "credit"));

  // Second round: details of the rows on screen and of the "waiting for the store" lane.
  const lane = (waitingApps ?? []) as { id: string; protocol: string; customer_id: string; store_id: string }[];
  const pageIds = pageRows.map(row => row.id);
  const [{ data: customerRows }, { data: applicationContexts }, { data: viewerRows }, { data: requestRows },
    { data: firstSeen, error: submissionsError }, { data: visibleStores }, { data: creditPortfolios }, similarity,
  ] = await Promise.all([
    selectByIds<{id:string;full_name:string;cpf:string}>(client,"customers","id, full_name, cpf",[...pageRows.map(row=>row.customer_id),...lane.map(row=>row.customer_id)]),
    selectByIds<{ id: string; operator_priority: boolean; field_agent_id: string | null; buyer_company: { legal_name: string } | null; proposed_entry_cents: number }>(raw,"applications","id, operator_priority, field_agent_id, buyer_company, proposed_entry_cents",pageIds),
    pageIds.length ? raw.from("application_viewers").select("application_id,user_id,seen_at").in("application_id", pageIds)
      .neq("user_id", user.id).gte("seen_at", new Date(Date.now() - VIEWER_WINDOW_MS).toISOString()).limit(200) : { data: [] },
    selectByIds<{application_id:string;reason:string|null;created_at:string}>(client,"application_decisions","application_id, reason, created_at",lane.map(row=>row.id),"application_id",{action:"needs_information"}),
    selectByIds<{id:string;submitted_at:string|null}>(client,"applications","id, submitted_at",decisionsError ? [] : decidedToday.map(row=>row.application_id)),
    selectByIds<{id:string;name:string;phone:string|null;whatsapp:string|null}>(client,"stores","id, name, phone, whatsapp",[...pageRows,...lane].map(row=>row.store_id)),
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
  const requestOf = new Map<string, { reason: string | null; created_at: string }>();
  for (const row of requestRows.sort((a, b) => a.created_at.localeCompare(b.created_at))) requestOf.set(row.application_id, row);

  return { settings, storeList, storesError, savedFilters, savedFiltersError, stats, decidedToday, decisionsError,
    result, pageRows, page, counts, openCounts, autoAssign, operatorName, creditTeam, lane, firstSeen, submissionsError,
    groupOf, similarityError: similarity?.error, portfolioOf, storeById, customerOf, contextOf, viewerOf, requestOf };
}
