import "server-only";
import { readPayoutCalendar, readPayoutCreditPage } from "@/lib/store/payout-calendar";
import { loadStorePayoutPage, type readPayoutFilters } from "@/lib/queries/payouts";
import type { requireStoreCan } from "@/lib/store/context";

type PayoutPeriod = { month: string; creditDay: string; creditPage: number };

export async function loadStorePayoutDashboard({ client, storeId }: Awaited<ReturnType<typeof requireStoreCan>>,
  filters: ReturnType<typeof readPayoutFilters>, requestedPage: number, { month, creditDay, creditPage }: PayoutPeriod) {
  const [{ data: store, error: storeError }, { data: summaryRows, error: summaryError }, payoutPage, calendarResult, creditResult, destinationUnit] = await Promise.all([
    client.rpc("store_payout_account", { p_store_id: storeId }).maybeSingle<{ payout_method: string | null; payout_destination: string | null }>(),
    client.rpc("payout_summary", { p_store_id: storeId }),
    loadStorePayoutPage(client, filters, requestedPage),
    client.rpc("store_payout_calendar", { p_month: month }),
    creditDay ? client.rpc("store_payout_credit_page", { p_day: creditDay, p_page: creditPage }) : null,
    client.from("stores").select("parent_store_id").eq("id", storeId).maybeSingle(),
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

  const calendar = calendarResult.error ? null : readPayoutCalendar(calendarResult.data);
  const credits = creditResult?.error ? null : readPayoutCreditPage(creditResult?.data);
  // The page uses payoutPage.error as its single unavailable state. Keep all
  // auxiliary failures there too; otherwise a failed summary/calendar lookup
  // is rendered as a valid zero/empty dashboard.
  const dashboardError = payoutPage.error ?? storeError ?? summaryError ?? calendarResult.error ?? creditResult?.error ?? destinationUnit.error ?? (receipts.error || history.error);
  return { store, storeError, summaryRows, summaryError, payoutPage: { ...payoutPage, error: dashboardError }, calendar, credits, usesParentDestination: Boolean(destinationUnit.data?.parent_store_id),
    payouts, resultCount, page, receiptIds, historyById, historyIncomplete };
}
