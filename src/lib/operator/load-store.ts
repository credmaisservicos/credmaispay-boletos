import "server-only";
import type { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { loadOperatorStoreRisk, loadStoreCreditCeiling } from "@/lib/operator/store-risk";
import { selectAllPages } from "@/lib/queries/batch";
import { STORE_REGISTRATION_COLUMNS, type StoreRegistrationRow } from "@/lib/store/registration";
import { addDays } from "@/lib/ui/dates";
import { todayInBrazil } from "@/lib/ui/labels";

type BranchRow = { id: string; name: string; active: boolean; slug: string; address_line: string | null; address_number: string | null; city: string | null; state: string | null };

export type OperatorStoreDetailQuery = {
  erro?: string; unidade?: string; convite?: string; reenvio?: string; loja?: string;
  criada?: string; usuario?: string; repasse?: string; desbloqueio?: string; notas?: string;
  cadastro?: string; credenciamento?: string; filial?: string; condicoes?: string; sessoes?: string;
  pix?: string; aba?: string; q?: string; ref?: string; pagina?: string; voltar?: string;
  rede?: string; carteira?: string; prova?: string; comissao_preco?: string;
};

export async function loadOperatorStore(
  { client, membership }: Awaited<ReturnType<typeof requireOperator>>,
  id: string,
  searchParams: Promise<OperatorStoreDetailQuery>,
) {
  const canFinance = operatorCan(membership.operator_role, "finance");
  const canAdmin = operatorCan(membership.operator_role, "admin");
  const today = todayInBrazil();
  const [{ data: storeRow }, { data: memberships }, { data: activity }, query, { data: fees }, { data: billing }, { data: blocked }, { data: openFee, error: openFeeError }, { data: payoutAccount, error: payoutAccountError }] = await Promise.all([
    client.from("stores").select("id, name, slug, active, created_at, segment, payout_method, commission_rate_bps, monthly_fee_cents, monthly_fee_since, setup_fee_cents, parent_store_id").eq("id", id).maybeSingle(),
    client.from("user_memberships").select("user_id, role, active, created_at, network_blocked_at").eq("store_id", id).order("created_at", { ascending: true }),
    client.from("audit_events").select("event_type, details, created_at").eq("store_id", id).order("created_at", { ascending: false }).limit(60),
    searchParams,
    client.from("store_fees").select("id, kind, reference_month, amount_cents, due_on, status, charge_id, pix_copy_paste, charge_expires_at").eq("store_id", id).order("due_on", { ascending: false }).limit(24),
    client.from("platform_settings").select("trial_days, setup_fee_cents, monthly_fee_cents, commission_rate_bps").eq("singleton", true).maybeSingle(),
    client.rpc("store_billing_block", { p_store_id: id }),
    // The oldest open fee is the one to collect; read apart so it is never cut by the 24-fee window above.
    client.from("store_fees").select("id, kind, reference_month, amount_cents, due_on, status, charge_id, pix_copy_paste, charge_expires_at").eq("store_id", id).eq("status", "open").order("due_on", { ascending: true }).limit(1).maybeSingle(),
    client.rpc("store_payout_account", { p_store_id: id }).maybeSingle<{ payout_destination: string | null; payout_pix_key_type: string | null }>(),
  ]);
  if (!storeRow) return null;
  const store = { ...storeRow, payout_destination: payoutAccount?.payout_destination ?? null, payout_pix_key_type: payoutAccount?.payout_pix_key_type ?? null };
  // Settings actions come back with a result flag: open the settings tab so the result is next to the form.
  const settingsResult = ["convite", "criada", "usuario", "repasse", "desbloqueio", "notas", "cadastro", "credenciamento", "filial", "condicoes", "sessoes", "loja", "erro"].some((key) => query[key as keyof typeof query]);
  const tab = query.aba === "clientes" || query.aba === "historico" || query.aba === "config" ? query.aba : settingsResult ? "config" : "visao";

  const [
    { data: parentStore }, { data: registrationRow }, { data: branches, error: branchesError }, networkAdmin,
    { data: onboarding }, { data: training }, { data: terms }, { data: nps }, { data: branchRows }, termAcceptances, termProofs,
    { data: controls }, { data: money, error: moneyError }, { data: blockHistory }, { data: monthly }, ceiling, { data: signupInvite, error: signupInviteError }, risk,
    { data: emails, error: emailError }, { count: recentSales, error: recentSalesError },
  ] = await Promise.all([
    store.parent_store_id ? client.from("stores").select("id, name").eq("id", store.parent_store_id).maybeSingle() : { data: null },
    client.from("stores").select(STORE_REGISTRATION_COLUMNS).eq("id", id).maybeSingle(),
    store.parent_store_id ? { data: [], error: null } : selectAllPages<BranchRow>((from, to) =>
      client.from("stores").select("id, name, active, slug, address_line, address_number, city, state").eq("parent_store_id", id).order("name").order("id").range(from, to)),
    canAdmin && !store.parent_store_id ? client.rpc("operator_store_network_admin", { p_store_id: id }) : { data: null, error: null },
    client.from("store_onboarding").select("items, notes, updated_at").eq("store_id", id).maybeSingle(),
    client.from("store_training").select("user_id, module").eq("store_id", id),
    client.from("staff_terms").select("user_id").eq("store_id", id),
    client.from("store_nps").select("score, comment, created_at").eq("store_id", id).order("created_at", { ascending: false }).limit(5),
    client.rpc("branch_links_for_store", { p_store_id: id }),
    canAdmin ? client.from("store_terms_acceptances").select("id,document_version,accepted_at").eq("store_id", id)
      .order("accepted_at", { ascending: false }).limit(30) : { data: null, error: null },
    canAdmin ? client.from("store_terms_representation").select("id,kind,status,created_at").eq("store_id", id)
      .in("status", ["pending", "approved", "rejected"]).order("created_at", { ascending: false }).limit(25) : { data: null, error: null },
    client.from("store_controls").select("unblocked_until, unblock_reason, internal_notes, updated_at").eq("store_id", id).maybeSingle(),
    // Database aggregates avoid the API's 1000-row cap.
    client.rpc("store_money_summary", { p_store_id: id }).maybeSingle<{ sale_count: number; sold_cents: number; paid_out_cents: number; to_pay_cents: number }>(),
    client.from("audit_events").select("event_type, details, created_at").eq("store_id", id).in("event_type", ["store.unblocked", "store.unblock_ended", "store.status_changed", "fee.paid", "fee.paid_manual"]).order("created_at", { ascending: false }).limit(20),
    client.rpc("operator_monthly_series", { p_months: 12, p_store_id: id }),
    (tab === "visao" || (tab === "config" && canAdmin)) ? loadStoreCreditCeiling(client, store.id, membership.operator_role) : null,
    tab === "config" && canAdmin && store.active ? client.rpc("operator_store_signup_invitation", { p_store_id: id }) : { data: null, error: null },
    tab === "visao" ? loadOperatorStoreRisk(client, store.id) : null,
    // Operator-only RPC; the admin key is not used to render this page.
    (memberships ?? []).length
      ? client.rpc("store_member_emails", { p_store_id: store.id })
      : { data: [], error: null },
    // A failed count must never raise the no-sales alert.
    client.from("sales").select("id", { count: "exact", head: true }).eq("store_id", id).in("status", ["active", "paid"]).gte("created_at", `${addDays(today, -30)}T00:00:00-03:00`),
  ]);
  const registration = registrationRow as unknown as StoreRegistrationRow | null;

  return {
    store, query, memberships, activity, fees, billing, blocked, openFee, openFeeError, payoutAccountError,
    parentStore, registration, branches, branchesError, networkAdmin, onboarding, training, terms, nps,
    branchRows, termAcceptances, termProofs, controls, money, moneyError, blockHistory, monthly, ceiling,
    signupInvite, signupInviteError, risk, emails, emailError, recentSales, recentSalesError, canAdmin, canFinance, today, tab,
  };
}
