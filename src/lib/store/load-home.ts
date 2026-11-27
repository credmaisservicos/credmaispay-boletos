import "server-only";
import { isPreviewMode } from "@/lib/preview/client";
import { loadSaleContextResult } from "@/lib/queries/billing";
import { loadApplicationRows, loadApprovalValidity } from "@/lib/queries/applications";
import { loadStoreFirstName, type requireStore } from "@/lib/store/context";
import { storeCan } from "@/lib/store/permissions";

/** Loads the store counter using the already authenticated, active unit context. */
export async function loadStoreHome({ client, storeId, user, membership }: Awaited<ReturnType<typeof requireStore>>, today: string) {
  const isAdmin = membership.role === "store_admin";
  const seesMoney = storeCan(membership, "financeiro");
  const canSell = storeCan(membership, "vender");
  const canRead = storeCan(membership, "propostas_ler");
  const todayStart = new Date(`${today}T00:00:00-03:00`).toISOString();
  const twoDaysAgo = new Date(Date.parse(todayStart) - 2 * 86_400_000).toISOString();
  // Every independent read in one parallel round trip (they were 10 sequential waves).
  const [
    [{ data: announcements }, { data: announcementReads }],
    { data: benchmarkData },
    [{ data: terms }, { data: lastNps }],
    { data: newFormRows, count: newForms },
    [recent, actionable, inReview, completed, payoutSummary, recentPayouts, lateFees],
    { data: summaryData, error: summaryError },
    [todayApps, todayApprovals],
    [{ data: reminders, error: remindersError }, { data: entryPending, error: entryPendingError }, { data: contractPending, error: contractPendingError }, { data: birthdays }],
    { data: repurchase },
    setup,
    firstName,
  ] = await Promise.all([
   Promise.all([
    client.from("store_announcements").select("id, title").order("created_at", { ascending: false }).limit(20),
    client.from("store_announcement_reads").select("announcement_id").eq("user_id", user.id),
   ]),
   client.rpc("store_benchmarks"),
   Promise.all([
    client.from("staff_terms").select("accepted_at").eq("user_id", user.id).limit(1).maybeSingle(),
    isAdmin ? client.from("store_nps").select("created_at").eq("user_id", user.id).order("created_at", { ascending: false }).limit(1).maybeSingle() : { data: null },
   ]),
   // New online forms: the count plus the 3 oldest names for the avatars on the waiting card.
   canRead ? client.from("pre_applications").select("id, full_name", { count: "exact" }).eq("store_id", storeId).eq("status", "new").order("created_at").limit(3) : { data: null, count: null },
   // Stores do not bill customers (CredMaisPay does): the overview shows sales and payouts instead.
   Promise.all([
    loadApplicationRows(client, { storeId, limit: 8, ascending: false, managementState: "active" }),
    loadApplicationRows(client, { storeId, limit: 200, ascending: false, managementState: "active", statuses: ["needs_information", "approved"] }),
    client.from("applications").select("id", { count: "exact", head: true }).eq("store_id", storeId).in("status", ["submitted", "in_review"]),
    client.from("applications").select("id", { count: "exact", head: true }).eq("store_id", storeId).eq("status", "sale_completed"),
    seesMoney ? client.rpc("payout_summary", { p_store_id: storeId }) : { data: null, error: null },
    seesMoney ? client.from("store_payouts").select("id, sale_id, source, amount_cents, status, created_at")
      .eq("store_id", storeId).order("created_at", { ascending: false }).limit(6) : { data: null, error: null },
    client.from("store_fees").select("id, kind, amount_cents, due_on").eq("store_id", storeId).eq("status", "open").lte("due_on", today),
   ]),
   // Charts, "today" money tiles, late sales and analysis stats: summed in the database (lists are capped at 1000 rows).
   client.rpc("store_home_summary", { p_store_id: storeId }),
   // "Today" widgets: since midnight in Brazil, as on the TV panel.
   Promise.all([
    client.from("applications").select("id", { count: "exact", head: true }).eq("store_id", storeId).gte("submitted_at", todayStart),
    client.from("application_decisions").select("id", { count: "exact", head: true }).eq("store_id", storeId).eq("action", "approved").gte("created_at", todayStart),
   ]),
   Promise.all([
    // Select the tenant-scoped foreign key explicitly because notes also reference customers by id alone.
    client.from("store_customer_notes").select("id, body, remind_on, customer_id, customers!store_customer_notes_customer_same_store!inner(full_name)").eq("store_id", storeId).eq("done", false)
      .not("remind_on", "is", null).lte("remind_on", today).order("remind_on").limit(20),
    client.from("sales").select("id, created_at, entry_charge_method").eq("store_id", storeId).eq("status", "active").eq("entry_status", "pending").lt("created_at", twoDaysAgo).order("created_at").limit(20),
    client.from("sale_contracts").select("sale_id, created_at").eq("store_id", storeId).eq("status", "pending").lt("created_at", twoDaysAgo).order("created_at").limit(20),
    client.rpc("store_customer_list", { p_store_id: storeId, p_query: "", p_filter: "aniversario_hoje", p_neighborhood: "", p_min_spent_cents: null, p_page: 1, p_page_size: 1 }),
   ]),
   canSell ? client.rpc("store_repurchase_candidates") : { data: null },
   // First steps of a new store (owner only).
   isAdmin ? Promise.all([
    client.from("stores").select("phone, whatsapp, address_line").eq("id", storeId).maybeSingle(),
    client.from("store_products").select("id", { count: "exact", head: true }).eq("store_id", storeId),
    client.from("applications").select("id", { count: "exact", head: true }).eq("store_id", storeId).not("submitted_at", "is", null),
    isPreviewMode().then(async preview => {
      if (!preview) {
        const { data, error } = await client.rpc("store_onboarding_status");
        const verified = typeof data === "object" && data !== null && "payout_status" in data && data.payout_status === "verified";
        return { verified, error, href: "/loja/conta#credenciamento" };
      }
      const { data, error } = await client.rpc("store_payout_account", { p_store_id: storeId });
      return { verified: Boolean(data?.[0]?.payout_destination), error, href: "/loja/repasses#conta-recebimento" };
    }),
   ]) : Promise.resolve(null),
   loadStoreFirstName(),
  ]);
  const approvedIds = actionable.rows.filter((row) => row.status === "approved").map((row) => row.id);
  const payouts = recentPayouts.data ?? [];
  const followSaleIds = [...(entryPending ?? []).map((row) => row.id), ...(contractPending ?? []).map((row) => row.sale_id)];
  const [{ validUntil, error: approvalValidityError }, { contexts: saleContexts, error: saleContextError }] = await Promise.all([
    loadApprovalValidity(client, approvedIds),
    loadSaleContextResult(client, [...payouts.map((item) => item.sale_id), ...followSaleIds]),
  ]);


  return { announcements, announcementReads, benchmarkData, terms, lastNps, newFormRows, newForms,
    recent, actionable, inReview, completed, payoutSummary, recentPayouts, lateFees, summaryData, summaryError, todayApps, todayApprovals,
    reminders, remindersError, entryPending, entryPendingError, contractPending, contractPendingError, birthdays,
    repurchase, setup, firstName, payouts, followSaleIds, validUntil, approvalValidityError, saleContexts, saleContextError };
}
