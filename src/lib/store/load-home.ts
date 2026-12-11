import "server-only";
import { isPreviewMode } from "@/lib/preview/client";
import { loadSaleContextResult } from "@/lib/queries/billing";
import { loadApplicationRows, loadApprovalValidity } from "@/lib/queries/applications";
import { loadStoreFirstName, type requireStore } from "@/lib/store/context";
import { storeCan } from "@/lib/store/permissions";

/** Loads only the data needed for the store's daily overview. */
export async function loadStoreHome({ client, storeId, user, membership }: Awaited<ReturnType<typeof requireStore>>, today: string) {
  const isAdmin = membership.role === "store_admin";
  const seesMoney = storeCan(membership, "financeiro");
  const canRead = storeCan(membership, "propostas_ler");
  const todayStart = new Date(`${today}T00:00:00-03:00`).toISOString();
  const twoDaysAgo = new Date(Date.parse(todayStart) - 2 * 86_400_000).toISOString();

  const [
    { data: terms },
    { count: newForms },
    [recent, actionable, inReview, completed, payoutSummary, lateFees],
    { data: summaryData, error: summaryError },
    [{ data: reminders, error: remindersError }, { data: entryPending, error: entryPendingError }, { data: contractPending, error: contractPendingError }],
    setup,
    firstName,
  ] = await Promise.all([
    client.from("staff_terms").select("accepted_at").eq("user_id", user.id).limit(1).maybeSingle(),
    canRead
      ? client.from("pre_applications").select("id", { count: "exact", head: true }).eq("store_id", storeId).eq("status", "new")
      : { data: null, count: null },
    Promise.all([
      loadApplicationRows(client, { storeId, limit: 5, ascending: false, managementState: "active" }),
      loadApplicationRows(client, { storeId, limit: 200, ascending: false, managementState: "active", statuses: ["needs_information", "approved"] }),
      client.from("applications").select("id", { count: "exact", head: true }).eq("store_id", storeId).in("status", ["submitted", "in_review"]),
      client.from("applications").select("id", { count: "exact", head: true }).eq("store_id", storeId).eq("status", "sale_completed"),
      seesMoney ? client.rpc("payout_summary", { p_store_id: storeId }) : { data: null, error: null },
      seesMoney ? client.from("store_fees").select("id, kind, amount_cents, due_on").eq("store_id", storeId).eq("status", "open").lte("due_on", today) : { data: null, error: null },
    ]),
    // Database aggregation keeps the daily indicators independent of the number of historic sales.
    client.rpc("store_home_summary", { p_store_id: storeId }),
    Promise.all([
      client.from("store_customer_notes").select("id, body, remind_on, customer_id, customers!store_customer_notes_customer_same_store!inner(full_name)").eq("store_id", storeId).eq("done", false)
        .not("remind_on", "is", null).lte("remind_on", today).order("remind_on").limit(20),
      client.from("sales").select("id, created_at, entry_charge_method").eq("store_id", storeId).eq("status", "active").eq("entry_status", "pending").lt("created_at", twoDaysAgo).order("created_at").limit(20),
      client.from("sale_contracts").select("sale_id, created_at").eq("store_id", storeId).eq("status", "pending").lt("created_at", twoDaysAgo).order("created_at").limit(20),
    ]),
    isAdmin ? Promise.all([
      client.from("stores").select("phone, whatsapp, address_line").eq("id", storeId).maybeSingle(),
      client.from("store_products").select("id", { count: "exact", head: true }).eq("store_id", storeId),
      client.from("applications").select("id", { count: "exact", head: true }).eq("store_id", storeId).not("submitted_at", "is", null),
      isPreviewMode().then(async preview => {
        if (!preview) {
          const { data, error } = await client.rpc("store_onboarding_status");
          const verified = typeof data === "object" && data !== null && "payout_status" in data && data.payout_status === "verified";
          return { verified, error, href: "/loja/perfil#credenciamento" };
        }
        const { data, error } = await client.rpc("store_payout_account", { p_store_id: storeId });
        return { verified: Boolean(data?.[0]?.payout_destination), error, href: "/loja/repasses#conta-recebimento" };
      }),
    ]) : Promise.resolve(null),
    loadStoreFirstName(user, membership),
  ]);

  const approvedIds = actionable.rows.filter((row) => row.status === "approved").map((row) => row.id);
  const followSaleIds = [...(entryPending ?? []).map((row) => row.id), ...(contractPending ?? []).map((row) => row.sale_id)];
  const [{ validUntil, error: approvalValidityError }, { contexts: saleContexts, error: saleContextError }] = await Promise.all([
    loadApprovalValidity(client, approvedIds),
    loadSaleContextResult(client, followSaleIds),
  ]);

  return {
    terms, newForms, recent, actionable, inReview, completed, payoutSummary, lateFees, summaryData, summaryError,
    reminders, remindersError, entryPending, entryPendingError, contractPending, contractPendingError,
    setup, firstName, followSaleIds, validUntil, approvalValidityError, saleContexts, saleContextError,
  };
}
