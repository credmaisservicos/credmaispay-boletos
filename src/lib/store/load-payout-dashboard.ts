import "server-only";
import { selectAllPages } from "@/lib/queries/batch";
import { loadStorePayoutPage, type readPayoutFilters } from "@/lib/queries/payouts";
import type { requireStoreCan } from "@/lib/store/context";

const planningColumns = "amount_cents, created_at, sales!store_payouts_sale_same_store(application_id)";

export type PlanningRow = { amount_cents: number; created_at: string; sales?: { application_id: string } | { application_id: string }[] | null };
type LandedRow = { amount_cents: number; completed_at: string | null };

type PayoutPeriod = { monthFrom: string; monthTo: string; creditFrom: string; creditTo: string };

export async function loadStorePayoutDashboard({ client, storeId }: Awaited<ReturnType<typeof requireStoreCan>>,
  filters: ReturnType<typeof readPayoutFilters>, requestedPage: number, { monthFrom, monthTo, creditFrom, creditTo }: PayoutPeriod) {
  const [{ data: store, error: storeError }, { data: summaryRows, error: summaryError }, payoutPage, { data: landedRows, error: landedError }, { data: openRows, error: openError }, { data: awaitingRows, error: awaitingError }, creditResult] = await Promise.all([
    client.rpc("store_payout_account", { p_store_id: storeId }).maybeSingle<{ payout_method: string | null; payout_destination: string | null }>(),
    client.rpc("payout_summary", { p_store_id: storeId }),
    loadStorePayoutPage(client, filters, requestedPage),
    selectAllPages<LandedRow>((from, to) => client.from("store_payouts").select("amount_cents, completed_at").eq("store_id", storeId)
      .eq("status", "completed").gte("completed_at", monthFrom).lt("completed_at", monthTo).order("id").range(from, to), Infinity),
    selectAllPages<PlanningRow & { approved_at: string | null }>((from, to) => client.from("store_payouts").select(`${planningColumns}, approved_at`).eq("store_id", storeId)
      .in("status", ["pending", "processing"]).order("id").range(from, to), Infinity),
    selectAllPages<PlanningRow>((from, to) => client.from("store_payouts").select(planningColumns).eq("store_id", storeId)
      .eq("status", "awaiting_approval").gte("created_at", monthFrom).lt("created_at", monthTo).order("id").range(from, to), Infinity),
    creditFrom ? selectAllPages<PlanningRow & LandedRow & { id: string }>((from, to) => client.from("store_payouts").select(`id, ${planningColumns}, completed_at`).eq("store_id", storeId)
      .eq("status", "completed").gte("completed_at", creditFrom).lt("completed_at", creditTo).order("completed_at").order("id").range(from, to), Infinity) : null,
  ]);
  const { rows: payouts, count: resultCount, page } = payoutPage;
  // Read the status metadata only for the visible records in the authorized unit.
  const completedIds = payouts.filter(row => row.status === "completed").map(row => row.id);
  const [history, receipts] = await Promise.all([
    payouts.length ? client.from("store_payouts").select("id, approved_at, processing_started_at, attempts, cancelled_at").eq("store_id", storeId).in("id", payouts.map((row) => row.id)) : { data: [], error: null },
    completedIds.length ? client.rpc("store_payout_receipt_ids", { p_ids: completedIds }) : { data: [], error: null },
  ]);
  const receiptIds = new Set((receipts.error || !Array.isArray(receipts.data) ? [] : receipts.data).map(row => row.payout_id));
  const historyById = new Map((history.data ?? []).map((row) => [row.id, row]));
  const historyIncomplete = Boolean(history.error || historyById.size !== payouts.length);

  return { store, storeError, summaryRows, summaryError, payoutPage, landedRows, landedError, openRows, openError,
    awaitingRows, awaitingError, creditResult, payouts, resultCount, page, receiptIds, historyById, historyIncomplete };
}
