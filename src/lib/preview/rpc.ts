import "server-only";
import { createHash } from "node:crypto";
import { usableCustomerEmail } from "@/lib/customer/email";
import { PREVIEW_FIELD_ID, PREVIEW_OPERATOR_ID, PREVIEW_TABLES } from "@/lib/preview/fixtures";

/**
 * Read-only database functions emulated over the fictitious preview data. `scope` is the store of
 * the preview user (null for the operator), mirroring the access checks of the real functions.
 */
type Row = Record<string, unknown>;
const table = (name: string) => PREVIEW_TABLES[name] ?? [];
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const addDays = (day: string, offset: number) => new Date(Date.parse(`${day}T12:00:00Z`) + offset * 86_400_000).toISOString().slice(0, 10);
const cents = (rows: Row[]) => rows.reduce((sum, row) => sum + Number(row.amount_cents ?? 0), 0);
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
const brazilDay = (iso: unknown) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(String(iso)));
const brazilHour = (iso: unknown) => Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/Sao_Paulo", hour: "numeric", hourCycle: "h23" }).format(new Date(String(iso))));
const daysAgoIso = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
const monthEnd = (offset: number) => {
  const [year, month] = today().split("-").map(Number);
  return new Date(Date.UTC(year, month + offset, 0)).toISOString().slice(0, 10);
};
const memberEmails = (storeId: unknown) => table("user_memberships").filter((row) => row.store_id === storeId)
  .map((row, index): Row => ({ ...row, email: index === 0 ? "responsavel@exemplo.com.br" : `equipe${index}@exemplo.com.br` }));
/** The last `count` months ("YYYY-MM"), oldest first, ending in the current month. */
const monthKeys = (count: number) => {
  const [year, month] = today().split("-").map(Number);
  return Array.from({ length: count }, (_, i) => new Date(Date.UTC(year, month - count + i, 1)).toISOString().slice(0, 7));
};
/** Gentle growth with a wave, ~0.6 to 1.2 (fictitious); `i` of `count` points, the last one is the current month. */
const curve = (i: number, count: number) => 0.62 + 0.5 * (i / Math.max(count - 1, 1)) + 0.07 * Math.sin(i * 1.7);
const cents100 = (value: number) => Math.round(value / 100) * 100;
const isOpen = (row: Row) => row.status !== "paid" && row.status !== "cancelled";
const daysBetween = (later: string, earlier: string) => Math.round((Date.parse(`${later}T12:00:00Z`) - Date.parse(`${earlier}T12:00:00Z`)) / 86_400_000);
const lateDays = (row: Row) => daysBetween(today(), String(row.due_on));
/** Store share of an installment: its principal part, net of the 5% CredCompras commission (fictitious rule). */
const storeShare = (installment: Row) => {
  const sale = table("sales").find((row) => row.id === installment.sale_id);
  if (!sale) return 0;
  const principal = Number(sale.sale_amount_cents) - Number(sale.entry_cents);
  return Math.round(Number(installment.amount_cents) * principal / Number(sale.total_installments_cents) * 0.95);
};


function previewApplicationRequestList(args: Row, scope: string | null) {
  const operator = args.p_operator === true, exporting = args.p_export === true;
  if (operator ? scope !== null : !scope || (args.p_store_id && args.p_store_id !== scope)) return null;
  const storeId = scope ?? args.p_store_id;
  const query = String(args.p_query ?? "").toLocaleLowerCase("pt-BR");
  const digits = query.replace(/\D/g, "");
  const phoneDigits = digits.replace(/^55([0-9]{10,11})$/, "$1");
  const includes = (value: unknown, term: string) => String(value ?? "").toLocaleLowerCase("pt-BR").includes(term);
  const now = Date.now(), todayKey = today();
  const matched = table("applications").filter(row =>
    (!storeId || row.store_id === storeId) &&
    (operator || (args.p_management === "archived" ? row.archived_at
      : args.p_management === "discarded" ? row.discarded_at : !row.archived_at && !row.discarded_at)) &&
    (!args.p_author || row.created_by === args.p_author) &&
    (!args.p_from || brazilDay(row.created_at) >= String(args.p_from)) &&
    (!args.p_to || brazilDay(row.created_at) <= String(args.p_to)) &&
    (args.p_min == null || Number(row.proposed_sale_amount_cents) >= Number(args.p_min)) &&
    (args.p_max == null || Number(row.proposed_sale_amount_cents) <= Number(args.p_max)) &&
    (!Array.isArray(args.p_ids) || args.p_ids.includes(row.id))
  ).map(row => {
    const customer = table("customers").find(item => item.id === row.customer_id && item.store_id === row.store_id);
    const store = table("stores").find(item => item.id === row.store_id);
    const sale = table("sales").find(item => item.application_id === row.id);
    const contract = table("sale_contracts").find(item => item.sale_id === sale?.id);
    const assigned = operator ? table("application_assignments").find(item => item.application_id === row.id) : undefined;
    const analyst = table("user_memberships").find(item => item.user_id === assigned?.user_id);
    const approval = !operator && row.status === "approved" ? table("application_decisions")
      .filter(item => item.application_id === row.id && item.action === "approved")
      .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))[0] : undefined;
    const status = String(row.status);
    const displayStatus = approval?.valid_until && String(approval.valid_until) < todayKey ? "expired" : status;
    return { row, status, displayStatus, customer, store, sale, contract, assigned, analyst, approval,
      waiting: Boolean(row.customer_waiting) && ["submitted", "in_review"].includes(status) };
  }).filter(item => !query || [item.customer?.full_name, item.row.protocol, operator ? item.store?.name : null].some(value => includes(value, query))
    || (digits.length >= 3 && includes(item.customer?.cpf, digits))
    || (!operator && digits.length >= 8 && includes(item.customer?.phone, digits.slice(-8)))
    || (operator && /^[0-9()+. -]+$/.test(query) && phoneDigits.length >= 8
      && String(item.customer?.phone ?? "").replace(/\D/g, "").includes(phoneDigits)));
  const base = args.p_waiting ? matched.filter(item => item.waiting) : matched;
  const counts: Record<string, number> = {};
  for (const item of base) counts[item.displayStatus] = (counts[item.displayStatus] ?? 0) + 1;
  const filtered = base.filter(item => (!Array.isArray(args.p_statuses) || args.p_statuses.includes(item.displayStatus))
    && (!args.p_pending_contract || (item.status === "sale_completed" && item.contract?.status === "pending")));
  filtered.sort((a, b) => {
    const recent = String(b.row.created_at).localeCompare(String(a.row.created_at));
    const order = args.p_order === "valor" ? Number(b.row.proposed_sale_amount_cents) - Number(a.row.proposed_sale_amount_cents)
      : args.p_order === "antigas" ? -recent
        : args.p_order === "cliente" ? String(a.customer?.full_name ?? "").localeCompare(String(b.customer?.full_name ?? ""), "pt-BR") : 0;
    return order || recent || String(a.row.id).localeCompare(String(b.row.id));
  });
  const page = exporting ? 1 : Math.min(Math.max(1, Math.ceil(filtered.length / 50)), Math.max(1, Number(args.p_page) || 1));
  const sent = operator && !exporting ? matched.filter(item => item.status !== "draft" && item.row.submitted_at) : [];
  const daysAgo = (item: (typeof sent)[number]) => (now - Date.parse(String(item.row.submitted_at))) / 86_400_000;
  const recent = sent.filter(item => daysAgo(item) >= 0 && daysAgo(item) <= 30);
  const previous = sent.filter(item => daysAgo(item) > 30 && daysAgo(item) <= 60);
  const approved = (item: (typeof sent)[number]) => ["approved", "sale_completed"].includes(item.status);
  const stages = (items: typeof sent) => [items.length, items.filter(approved).length,
    items.filter(item => item.contract?.status === "accepted").length, items.filter(item => item.status === "sale_completed").length];
  const daily: Record<string, number> = {};
  for (const item of sent) {
    const day = brazilDay(item.row.submitted_at);
    daily[day] = (daily[day] ?? 0) + 1;
  }
  const rates = new Map<unknown, { id: unknown; name: unknown; sent: number; approved: number }>();
  for (const item of recent) {
    const id = item.row.store_id;
    const rate = rates.get(id) ?? { id, name: item.store?.name ?? "Loja", sent: 0, approved: 0 };
    rate.sent++;
    if (approved(item)) rate.approved++;
    rates.set(id, rate);
  }

  return { data: {
    items: filtered.slice((page - 1) * 50, exporting ? 5000 : page * 50).map(item => ({
      ...item.row, customer_name: item.customer?.full_name ?? null, cpf: item.customer?.cpf ?? null, store_name: item.store?.name ?? null,
      valid_until: item.approval?.valid_until ?? null, display_status: item.displayStatus, sale_status: item.sale?.status ?? null, entry_cents: item.sale?.entry_cents ?? null,
      entry_status: item.sale?.entry_status ?? null, entry_charge_method: item.sale?.entry_charge_method ?? null,
      contract_status: item.contract?.status ?? null, assigned_to: item.assigned?.user_id ?? null,
      analyst_name: item.analyst ? item.analyst.display_name ?? "Operador" : null,
    })),
    page, count: filtered.length, status_counts: counts, waiting_count: matched.filter(item => item.waiting).length,
    first_open_id: operator ? filtered.find(item => ["submitted", "in_review", "needs_information"].includes(item.status))?.row.id : null,
    store_name: table("stores").find(item => item.id === storeId)?.name ?? null,
    current_funnel: stages(recent), previous_funnel: stages(previous), daily,
    store_rates: [...rates.values()].sort((a, b) => b.sent - a.sent).slice(0, 10),
  } };
}

export function previewRpc(name: string, args: Record<string, unknown>, scope: string | null, networkAdmin = false, actorId?: string): { data: unknown } | null {
  if (name === "get_field_commission_policy") return scope ? null : { data: { release_event: "entry_paid", delay_days: 0, cancellation: "review" } };
  if (name === "collection_policy_calendar") return { data: { ...table("platform_settings")[0], holidays: table("holidays").map(row => row.day) } };
  if (name === "operator_inactive_monthly_fees") return scope ? null : { data: { count: 0, items: [] } };
  if (name === "application_request_list") return previewApplicationRequestList(args, scope);
  // Network tools of the matrix: empty in the demo (no sale or stock movement happens there).
  // Demo contacts behave as confirmed by the customer: the store sees them protected.
  if (name === "customer_contact_locked") return { data: true };
  if (name === "unit_network_notices") return scope ? { data: [] } : null;
  if (name === "store_network_pending") return scope && networkAdmin ? { data: { today: new Date().toISOString().slice(0, 10), counts: [], items: [] } } : null;
  if (name === "store_network_stock") return scope && networkAdmin ? { data: { page: 1, total: 0, products: [] } } : null;
  if (name === "store_network_transfers" || name === "network_notices_overview") return scope && networkAdmin ? { data: { page: 1, items: [] } } : null;
  if (name === "network_store_defaults" || name === "network_goals") return scope && networkAdmin ? { data: [] } : null;
  if (name === "read_audited_sale_contract") {
    if (actorId === PREVIEW_FIELD_ID) return { data: [] };
    const contract = table("sale_contracts").find(row => row.sale_id === args.p_sale_id && (!scope || row.store_id === scope));
    if (!contract) return { data: [] };
    const { status, template_version, body, body_sha256, created_at, accepted_at, accepted_name,
      accepted_ip, accepted_user_agent, accepted_pdf_sha256, accepted_channel } = contract;
    return { data: [{
      status, template_version, body, body_sha256, created_at, accepted_at, accepted_name,
      accepted_ip: scope ? null : accepted_ip, accepted_user_agent: scope ? null : accepted_user_agent,
      accepted_pdf_sha256, accepted_channel,
    }] };
  }
  const storeFilter = scope ?? (typeof args.p_store_id === "string" ? args.p_store_id : null);
  const inScope = (row: Row) => !storeFilter || row.store_id === storeFilter;
  const mine = (name: string) => table(name).filter((row) => row.store_id === scope);
  const liveSales = () => mine("sales").filter((row) => row.status !== "cancelled");
  const appOf = (sale: Row) => table("applications").find((row) => row.id === sale.application_id);

  if (name === "operator_announcement_page" && !scope) {
    const all = table("store_announcements").slice()
      .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)) || String(b.id).localeCompare(String(a.id)));
    const active = table("stores").filter(row => row.active && !String(row.slug ?? "").startsWith("loja-teste-qa-"));
    const bySegment = new Map<string, number>();
    for (const row of active) if (typeof row.segment === "string") bySegment.set(row.segment, (bySegment.get(row.segment) ?? 0) + 1);
    const reads = new Map<unknown, Set<unknown>>();
    for (const row of table("store_announcement_reads")) {
      const stores = reads.get(row.announcement_id) ?? new Set<unknown>();
      stores.add(row.store_id);
      reads.set(row.announcement_id, stores);
    }
    const byStoreId = new Map(active.map(store => [store.id, store.name]));
    const page = Math.min(Number(args.p_page) || 1, Math.max(1, Math.ceil(all.length / 50)));
    const now = new Date().toISOString();
    return { data: { count: all.length, page, segments: [...bySegment.keys()].sort(),
      scheduled: all.filter(row => !row.cancelled_at && String(row.visible_from) > now).length,
      cancelled: all.filter(row => row.cancelled_at).length,
      read_total: all.reduce((sum, row) => sum + (reads.get(row.id)?.size ?? 0), 0),
      rows: all.slice((page - 1) * 50, page * 50).map(row => ({ ...row,
        read_count: reads.get(row.id)?.size ?? 0, target_name: byStoreId.get(row.store_id) ?? null,
        target_count: row.audience === "store" ? 1 : row.audience === "segment" ? bySegment.get(String(row.segment)) ?? 0 : active.length,
      })),
    } };
  }
  if (name === "operator_sales_page" && !scope) {
    const query = String(args.p_query ?? "").toLocaleLowerCase("pt-BR"), digits = query.replace(/\D/g, "");
    const active = table("sales").filter(sale => inScope(sale) && (!args.p_status || sale.status === args.p_status)
      && (!args.p_from || brazilDay(sale.created_at) >= String(args.p_from))
      && (!args.p_until || brazilDay(sale.created_at) <= String(args.p_until)))
      .map(sale => {
        const app = appOf(sale), customer = table("customers").find(row => row.id === app?.customer_id && row.store_id === sale.store_id);
        const store = table("stores").find(row => row.id === sale.store_id);
        return { sale, app, customer, store };
      }).filter(({ app, customer }) => !query || [app?.protocol, customer?.full_name].some(value => String(value ?? "").toLocaleLowerCase("pt-BR").includes(query))
        || (digits.length >= 3 && String(customer?.cpf ?? "").includes(digits)))
      .sort((a, b) => String(b.sale.created_at).localeCompare(String(a.sale.created_at)) || String(b.sale.id).localeCompare(String(a.sale.id)));
    const exporting = args.p_export === true;
    const start = exporting ? Math.max(0, active.findIndex(({ sale }) => sale.id === args.p_after_id) + 1) : (Math.max(1, Number(args.p_page) || 1) - 1) * 50;
    const rows = active.slice(start, start + (exporting ? 500 : 50)).map(({ sale, app, customer, store }) => {
      const { id, store_id, application_id, status, sale_amount_cents, entry_cents, installment_count, total_installments_cents, entry_status, created_at } = sale;
      const parts = table("installments").filter(part => part.sale_id === id && part.store_id === store_id);
      const open = parts.filter(isOpen);
      return { id, store_id, application_id, status, sale_amount_cents, entry_cents, installment_count, total_installments_cents, entry_status, created_at,
        customerName: customer?.full_name ?? "Cliente", protocol: app?.protocol ?? "", storeName: store?.name ?? "Loja",
        paidCount: parts.filter(part => part.status === "paid").length, overdueCount: open.filter(part => String(part.due_on) < String(args.p_today)).length, openCents: cents(open) };
    });
    return { data: { total: exporting ? null : active.length, rows } };
  }

  if (!scope && name === "operator_ratings_totals") {
    const scores = table("customer_ratings").filter((row) => inScope(row)
      && (args.p_score == null || args.p_score === row.store_stars || args.p_score === row.service_stars)
      && (!args.p_comments || (row.comment != null && row.comment !== "")));
    const feedback = table("customer_requests");
    return { data: [
      ...[1, 2, 3, 4, 5].flatMap((stars) => [
        { group_name: "store", stars, total: scores.filter((row) => row.store_stars === stars).length },
        { group_name: "service", stars, total: scores.filter((row) => row.service_stars === stars).length },
        { group_name: "support", stars, total: feedback.filter((row) => row.feedback === stars).length },
      ]),
      { group_name: "low", stars: 0, total: scores.filter((row) => Number(row.store_stars) <= 2 || Number(row.service_stars) <= 2).length },
    ] };
  }

  if (!scope && name === "operator_overdue_workbench") {
    const overdue = table("installments").filter((row) => isOpen(row) && lateDays(row) > 0)
      .map((row) => ({ ...row, late_days: lateDays(row) }) as Row)
      .sort((a, b) => String(a.due_on).localeCompare(String(b.due_on)) || String(a.id).localeCompare(String(b.id)));
    const search = String(args.p_query ?? "").toLocaleLowerCase("pt-BR");
    const filtered = overdue.filter((row) => {
      if (!inScope(row) || Number(row.late_days) < Number(args.p_min_days) || (args.p_max_days != null && Number(row.late_days) > Number(args.p_max_days))) return false;
      if (!search) return true;
      const sale = table("sales").find((sale) => sale.id === row.sale_id);
      const app = sale ? appOf(sale) : undefined;
      const customer = table("customers").find((customer) => customer.id === app?.customer_id);
      const store = table("stores").find((store) => store.id === row.store_id);
      return [app?.protocol, customer?.full_name, store?.name].some((value) => String(value ?? "").toLocaleLowerCase("pt-BR").includes(search));
    });
    const start = (Number(args.p_page) - 1) * 50;
    const items = filtered.slice(start, start + 50);
    const sales = new Set(overdue.map((row) => row.sale_id));
    const last = new Map<unknown, Row>();
    for (const contact of [...table("collection_contacts")].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)) || String(b.id).localeCompare(String(a.id)))) {
      if (sales.has(contact.sale_id) && !last.has(contact.sale_id)) last.set(contact.sale_id, contact);
    }
    const promises = [...last.values()].filter((contact) => contact.promised_on && String(contact.promised_on) <= today() && (contact.promise_status ?? "open") === "open")
      .sort((a, b) => String(a.promised_on).localeCompare(String(b.promised_on)));
    const aging = [7, 15, 30, 60, 90, Infinity].map((max, index, bounds) => {
      const rows = overdue.filter((row) => Number(row.late_days) > (bounds[index - 1] ?? 0) && Number(row.late_days) <= max);
      return { bucket: index + 1, count: rows.length, cents: cents(rows) };
    });
    const storeRank = table("stores").map((store) => ({ id: store.id, cents: cents(overdue.filter((row) => row.store_id === store.id)) }))
      .filter((store) => store.cents > 0).sort((a, b) => b.cents - a.cents).slice(0, 6);
    const picked = overdue.find((row) => row.id === args.p_selected) ?? null;
    return { data: { items, total: filtered.length, total_count: overdue.length, total_cents: cents(overdue), aging, store_rank: storeRank,
      no_contact: sales.size - last.size, promises_due: promises.length, agenda: promises.slice(0, 20),
      contacts: [...last.values()].filter((contact) => items.some((row) => row.sale_id === contact.sale_id)),
      picked, picked_siblings: picked ? overdue.filter((row) => row.sale_id === picked.sale_id).length : null } };
  }

  if (!scope && (name === "operator_store_directory_metrics" || name === "operator_store_directory_snapshot")) {
    const ids = name === "operator_store_directory_snapshot" ? table("stores").map(store => store.id) : Array.isArray(args.p_stores) ? args.p_stores : [];
    return { data: ids.map((store_id) => {
      const open = table("installments").filter((row) => row.store_id === store_id && isOpen(row));
      return { store_id, blocked: false, open_cents: cents(open), overdue_cents: cents(open.filter((row) => String(row.due_on) < today())),
        sold_cents: sum(table("sales").filter((row) => row.store_id === store_id && brazilDay(row.created_at) >= String(args.p_since)).map((row) => Number(row.sale_amount_cents))),
        open_count: table("applications").filter((row) => row.store_id === store_id && ["submitted", "in_review", "needs_information"].includes(String(row.status))).length };
    }) };
  }

  if (!scope && name === "operator_fee_months") {
    const fees = table("store_fees").filter((row) => String(row.reference_month) >= String(args.p_from) && String(row.reference_month) <= String(args.p_to));
    return { data: [...new Set(fees.map((row) => row.reference_month))].map((month) => {
      const invoices = fees.filter((row) => row.reference_month === month && row.status !== "cancelled");
      const paid = invoices.filter((row) => row.status === "paid");
      return { month, invoice_count: invoices.length, paid_count: paid.length, paid_cents: cents(paid) };
    }) };
  }

  if (!scope && name === "operator_preapproval_summary") return { data: { active_count: 0, active_cents: 0, largest_cents: null, expiring: 0, recent_count: 0, used_count: 0, stores: [] } };
  if (!scope && ["operator_preapproval_candidates", "operator_preapproval_campaign"].includes(name)) return { data: [] };

  if (name === "store_payout_account") {
    const store = table("stores").find((row) => row.id === args.p_store_id && (!scope || row.id === scope));
    if (!store) return { data: [] };
    const destination = typeof store.payout_destination === "string" ? store.payout_destination : null;
    return { data: [{
      payout_method: store.payout_method ?? null,
      payout_destination: scope && destination ? `••••${destination.length > 4 ? destination.slice(-4) : ""}` : destination,
      payout_pix_key_type: scope ? null : store.payout_pix_key_type ?? null,
    }] };
  }

  const exampleBranch = "00000000-0000-4000-8000-0000000000b2";
  if (name === "my_store_network") return { data: !scope || !networkAdmin ? [] : [
    { store_id: scope, name: table("stores").find((row) => row.id === scope)?.name ?? "Loja Exemplo", city: "São Paulo", state: "SP", neighborhood: "Centro", is_head_office: true, active: true },
    { store_id: exampleBranch, name: "Loja Exemplo · Shopping", city: "Campinas", state: "SP", is_head_office: false, active: true },
  ] };
  if (name === "can_edit_delegated_branch_team") return { data: false };
  if (name === "matrix_branch_payout_preview") {
    const store = scope && networkAdmin && !args.p_request_id ? table("stores").find(row => row.id === scope) : null;
    const pix = store?.payout_method === "pix" && typeof store.payout_destination === "string" && store.payout_pix_key_type;
    return { data: store ? { matrix_name: store.name,
      pix_mask: pix ? `••••${String(store.payout_destination).length > 4 ? String(store.payout_destination).slice(-4) : ""}` : null,
      pix_type: pix || null } : null };
  }
  if (name === "network_staff") {
    if (!scope || !networkAdmin) return { data: [] };
    const grant = (store_id: string, profile: string) => ({ store_id, profile, permissions: {}, active: true, staff_sees_own_only: true });
    const members = [
      { user_id: "00000000-0000-4000-8000-0000000000d1", email: "ana@exemplo.invalid", display_name: "Ana (exemplo)",
        status: "active", grants: [grant(scope, "gerente")] },
      { user_id: "00000000-0000-4000-8000-0000000000d2", email: "bruno@exemplo.invalid", display_name: "Bruno (exemplo)",
        status: "pending", grants: [grant(exampleBranch, "vendedor")] },
      { user_id: "00000000-0000-4000-8000-0000000000d3", email: "carla@exemplo.invalid", display_name: "Carla (exemplo)",
        status: "active", grants: [grant(scope, "vendedor"), grant(exampleBranch, "caixa")] },
    ];
    const search = String(args.p_search ?? "").trim().toLowerCase();
    const offset = Number(args.p_offset) || 0;
    return { data: members.filter((member) => (!args.p_status || member.status === args.p_status)
      && (!args.p_store_id || member.grants.some(({ store_id }) => store_id === args.p_store_id))
      && `${member.display_name} ${member.email}`.toLowerCase().includes(search)).slice(offset, offset + 21)
      .map((member) => ({ ...member, can_resend: false, can_grant: false })) };
  }
  if (name === "network_activity") return { data: !scope || !networkAdmin ? [] : [
    ["application.submitted", "Carla (exemplo)", "CMP-2026-01048", 0.05], ["sale.completed", "Ana (exemplo)", "CMP-2026-01045", 0.2], ["store.member_assigned", "Ana (exemplo)", null, 1.1], ["application.approved", "CredCompras", "CMP-2026-01045", 1.4],
  ].map(([event_type, actor_name, protocol, days], index) => ({ id: `activity-${index}`, event_type, created_at: daysAgoIso(Number(days)), actor_name, protocol })) };
  if (name === "network_team_counts") return { data: !scope || !networkAdmin ? [] : [
    { store_id: scope, active: 2, pending: 0, inactive: 0 }, { store_id: exampleBranch, active: 1, pending: 1, inactive: 0 },
  ] };
  if (name === "network_staff_controls") return { data: !scope || !networkAdmin ? [] : ((args.p_users ?? []) as string[])
    .map((user_id, index) => ({ user_id, last_sign_in_at: index === 1 ? null : daysAgoIso(index + 0.2), blocked_here: false, works_outside: false })) };
  if (name === "store_network_comparison" && scope && networkAdmin) {
    type PreviewUnit = { store_id: string; name: string; neighborhood?: string; is_head_office: boolean };
    type PreviewTotal = { store_id: string; category: string; status: string; count: number; cents: string };
    const units = previewRpc("my_store_network", {}, scope, networkAdmin)?.data as PreviewUnit[];
    const snapshot = previewRpc("store_network_overview", args, scope, networkAdmin)?.data as { totals: PreviewTotal[] };
    const inPeriod = (day: string) => day >= String(args.p_from) && day <= String(args.p_to);
    return { data: units.filter(unit => !args.p_store || unit.store_id === args.p_store).map(unit => {
      const totals = snapshot.totals.filter(row => row.store_id === unit.store_id);
      const metric = (category: string, statuses?: string[]) => totals.filter(row => row.category === category && (!statuses || statuses.includes(row.status)))
        .reduce((acc, row) => ({ count: acc.count + row.count, cents: acc.cents + BigInt(row.cents) }), { count: 0, cents: BigInt(0) });
      const sale = metric("vendas", ["active", "paid"]), retail = metric("balcao"), advance = metric("antecipacoes", ["completed"]);
      const decisions = table("application_decisions").filter(row => row.store_id === unit.store_id &&
        (row.action === "approved" || row.action === "rejected") && inPeriod(brazilDay(row.created_at)));
      const activeSales = new Set(table("sales").filter(row => row.store_id === unit.store_id && row.status === "active").map(row => row.id));
      const late = table("installments").filter(row => row.store_id === unit.store_id && activeSales.has(row.sale_id) && isOpen(row) &&
        !row.agreement_id && !row.written_off_at && String(row.due_on) < today() && inPeriod(String(row.due_on)));
      return { store_id: unit.store_id, store_name: unit.name, neighborhood: unit.neighborhood ?? null, is_head_office: unit.is_head_office,
        sale_count: sale.count, sale_cents: String(sale.cents), retail_count: retail.count, retail_cents: String(retail.cents),
        decided_count: decisions.length, approved_count: decisions.filter(row => row.action === "approved").length,
        advance_count: advance.count, advance_cents: String(advance.cents), late_sales: new Set(late.map(row => row.sale_id)).size };
    }) };
  }
  if (name === "store_network_overview" && scope && networkAdmin) {
    type Snapshot = {
      store_id: string; id: string; category: string; status: string; occurred_at: string;
      reference: string | null; amount_cents: string | null; detail_id: string | null; source: string | null;
    };
    const rows: Snapshot[] = [];
    const add = (row: Row, category: string, status: unknown, occurredAt: unknown, amountCents: unknown, ref?: unknown, detailId?: unknown, source?: unknown) => {
      if (!occurredAt) return;
      const day = brazilDay(occurredAt);
      if (day < String(args.p_from) || day > String(args.p_to)) return;
      if (args.p_category && category !== args.p_category) return;
      if (args.p_store && row.store_id !== args.p_store) return;
      if (args.p_status && status !== args.p_status &&
        !(args.p_status === "analysis" && status === "submitted" || args.p_status === "analysis" && status === "in_review") &&
        !(args.p_status === "completed" && category === "vendas" && (status === "active" || status === "paid"))) return;
      rows.push({ store_id: String(row.store_id), id: String(row.id), category, status: String(status), occurred_at: String(occurredAt),
        reference: ref == null ? null : String(ref), amount_cents: amountCents == null ? null : String(amountCents),
        detail_id: detailId == null ? null : String(detailId), source: source == null ? null : String(source) });
    };
    for (const app of mine("applications")) {
      const sale = mine("sales").find((row) => row.application_id === app.id);
      const contract = sale && mine("sale_contracts").find((row) => row.sale_id === sale.id);
      const status = contract?.status === "pending" ? "awaiting_signature" : app.status;
      add(app, "propostas", status, app.created_at, app.proposed_sale_amount_cents, app.protocol, app.id);
    }
    for (const sale of mine("sales")) {
      add(sale, "vendas", sale.status, sale.created_at, sale.sale_amount_cents, appOf(sale)?.protocol, sale.application_id);
      add(sale, "caixa", "entry", sale.entry_paid_at, sale.entry_cents, null, sale.application_id);
    }
    for (const payout of mine("store_payouts")) {
      const sale = mine("sales").find((row) => row.id === payout.sale_id);
      add(payout, payout.source === "advance" ? "antecipacoes" : "repasses", payout.status, payout.completed_at ?? payout.created_at,
        payout.amount_cents, sale && appOf(sale)?.protocol, sale?.application_id, payout.source);
    }
    for (const fee of mine("store_fees")) add(fee, "mensalidades", fee.status === "open" && String(fee.due_on) < today() ? "overdue" : fee.status,
      `${fee.due_on}T00:00:00-03:00`, fee.amount_cents, null, fee.id, fee.kind);
    for (const form of mine("pre_applications")) add(form, "fichas", form.status, form.created_at, form.amount_cents, form.full_name, form.id);
    for (const item of mine("installments")) {
      const sale = mine("sales").find((row) => row.id === item.sale_id);
      add(item, "caixa", "installment", item.paid_at, item.paid_amount_cents ?? item.amount_cents, null, sale?.application_id);
    }
    const demoSale = { store_id: exampleBranch, id: "00000000-0000-4000-8000-0000000000e5" };
    const instant = `${today()}T10:00:00-03:00`;
    add(demoSale, "balcao", "pix", instant, 12501, null, demoSale.id, "pix");
    add(demoSale, "caixa", "retail", instant, 12501, null, demoSale.id, "pix");

    const totals = new Map<string, { store_id: string; category: string; status: string; count: number; cents: string }>();
    for (const row of rows) {
      const key = `${row.store_id}:${row.category}:${row.status}`;
      const total = totals.get(key) ?? { store_id: row.store_id, category: row.category, status: row.status, count: 0, cents: "0" };
      total.count++;
      total.cents = String(BigInt(total.cents) + BigInt(row.amount_cents ?? "0"));
      totals.set(key, total);
    }
    rows.sort((a, b) => b.occurred_at.localeCompare(a.occurred_at) || a.id.localeCompare(b.id));
    const page = Math.min(Math.max(1, Number(args.p_page ?? 1)), Math.max(1, Math.ceil(rows.length / 30)));
    return { data: { totals: [...totals.values()], items: args.p_category ? rows.slice((page - 1) * 30, page * 30) : [], total_count: rows.length, page } };
  }

  if (name === "store_credit_portfolios" && scope === null) return { data: [] };
  if (name === "store_money_summary" && scope === null) {
    const storeId = String(args.p_store_id);
    const sales = table("sales").filter((row) => row.store_id === storeId && row.status !== "cancelled");
    const open = table("installments").filter((row) => sales.some((sale) => sale.id === row.sale_id) && isOpen(row));
    const payouts = table("store_payouts").filter((row) => row.store_id === storeId && row.status !== "cancelled");
    return { data: {
      sale_count: sales.length, sold_cents: sales.reduce((sum, row) => sum + Number(row.sale_amount_cents), 0),
      open_count: open.length, open_cents: open.reduce((sum, row) => sum + Number(row.amount_cents), 0),
      overdue_cents: open.filter((row) => String(row.due_on) < today()).reduce((sum, row) => sum + Number(row.amount_cents), 0),
      paid_out_cents: payouts.filter((row) => row.status === "completed").reduce((sum, row) => sum + Number(row.amount_cents), 0),
      to_pay_cents: payouts.filter((row) => row.status !== "completed").reduce((sum, row) => sum + Number(row.amount_cents), 0),
    } };
  }
  if (name === "case_followup_renegotiation" && scope === null) {
    const sale = table("sales").find((row) => row.status === "active");
    if (!sale) return { data: null };
    const balance = table("installments").filter((row) => row.sale_id === sale.id && isOpen(row)).reduce((sum, row) => sum + Number(row.amount_cents), 0);
    const customer = table("customers").find((row) => row.id === appOf(sale)?.customer_id);
    const entry = cents100(balance * 0.2);
    const part = Math.floor((balance - entry) / 4);
    return { data: { request_id: String(args.p_request_id), request_status: "open", sale_id: sale.id, application_id: sale.application_id, sale_status: "active", customer_name: customer?.full_name ?? "Cliente", created_at: new Date(Date.now() - 86_400_000).toISOString(), total_cents: balance, entry_cents: entry, installments: [part, part, part, balance - entry - part * 3], current_balance_cents: balance, decision: null } };
  }
  if (name === "operator_deadline_summary" && scope === null) return { data: { overdue: 0, overdue_24h: 0, today: 0 } };
  if (name === "operator_analysis_queue" && scope === null) {
    const OPEN = ["submitted", "in_review", "needs_information"];
    const tests: Record<string, (row: Row) => boolean> = { "na-loja": (row) => Boolean(row.customer_waiting) && row.status === "submitted", aguardando: (row) => row.status === "submitted", "em-analise": (row) => row.status === "in_review", informacao: (row) => row.status === "needs_information" };
    const query = String(args.p_query ?? "").trim().toLocaleLowerCase("pt-BR");
    const open = table("applications").filter((row) => OPEN.includes(String(row.status))).map((row): Row => ({
      ...row, customer_name: table("customers").find((customer) => customer.id === row.customer_id)?.full_name ?? "Cliente",
      store_name: table("stores").find((store) => store.id === row.store_id)?.name ?? "Loja", assigned_to: null, recommendation: null, late: false,
    }));
    const order = String(args.p_order ?? "espera");
    const matching = open.filter((row) => (!query || `${row.customer_name} ${row.protocol} ${row.store_name}`.toLocaleLowerCase("pt-BR").includes(query)) && (!args.p_store || row.store_id === args.p_store))
      .sort((a, b) => order === "maior" ? Number(b.proposed_sale_amount_cents) - Number(a.proposed_sale_amount_cents) : order === "menor" ? Number(a.proposed_sale_amount_cents) - Number(b.proposed_sale_amount_cents)
        : order === "recentes" ? String(b.submitted_at ?? b.created_at).localeCompare(String(a.submitted_at ?? a.created_at)) : Number(Boolean(b.customer_waiting)) - Number(Boolean(a.customer_waiting)) || String(a.submitted_at ?? a.created_at).localeCompare(String(b.submitted_at ?? b.created_at)));
    const filtered = matching.filter(tests[String(args.p_filter)] ?? (() => true));
    const size = 50, pages = Math.max(1, Math.ceil(filtered.length / size)), page = Math.min(pages, Math.max(1, Number(args.p_page) || 1));
    const counts = Object.fromEntries(Object.entries(tests).map(([key, test]) => [key, matching.filter(test).length]));
    return { data: { items: filtered.slice((page - 1) * size, page * size), count: filtered.length, page, page_count: pages, total_open: open.length, late_count: 0, late_waiting_count: 0,
      waiting_count: open.filter(tests["na-loja"]).length, counts: { todos: matching.length, ...counts }, open_counts: { todos: open.length, ...Object.fromEntries(Object.entries(tests).map(([key, test]) => [key, open.filter(test).length])) } } };
  }

  if (name === "operator_team" && scope === null) {
    return { data: table("user_memberships").filter((row) => row.role === "operator").map((row, index) => ({
      ...row, email: index === 0 ? "administrador@exemplo.com.br" : `operador${index}@exemplo.com.br`,
      last_sign_in_at: null, mfa_enabled: false,
    })) };
  }

  if (name === "operator_customer_inbox_metrics" && scope === null) {
    const now = Date.now(), todayKey = brazilDay(new Date(now).toISOString());
    const recent = table("customer_requests").filter(row => Date.parse(String(row.created_at)) >= now - 30 * 86_400_000)
      .sort((a, b) => Date.parse(String(b.created_at)) - Date.parse(String(a.created_at)) || String(a.id).localeCompare(String(b.id)));
    const days = new Map<string, number>();
    const kinds = new Map<string, number>([["segunda_via", 0], ["renegociacao", 0], ["atualizar_dados", 0], ["duvida", 0]]);
    for (const row of recent) {
      const day = brazilDay(row.created_at), kind = String(row.kind);
      days.set(day, (days.get(day) ?? 0) + 1);
      kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
    }
    const times = recent.flatMap(row => typeof row.responded_at === "string"
      ? [Math.max(0, Date.parse(row.responded_at) - Date.parse(String(row.created_at)))] : []);
    const rated = recent.flatMap(row => row.feedback == null ? [] : [Number(row.feedback)]);
    const ratings = rated.filter(value => value >= 1 && value <= 5);
    return { data: {
      days: Array.from({ length: 14 }, (_, index) => { const day = addDays(todayKey, index - 13); return { day, count: days.get(day) ?? 0 }; }),
      kinds: [...kinds].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([kind, count]) => ({ kind, count })),
      responded_count: times.length, average_response_ms: times.length ? sum(times) / times.length : null,
      rating_count: rated.length, average_rating: ratings.length ? sum(ratings) / ratings.length : null,
    } };
  }

  if (name === "operator_service_report" && scope === null) {
    type TimedRow = Row & { author: unknown; ms: number | null };
    const since = Date.parse(`${addDays(today(), -30)}T00:00:00-03:00`);
    const recent = (name: string) => table(name).filter(row => Date.parse(String(row.created_at)) >= since);
    const elapsed = (start: unknown, end: unknown) => typeof end === "string" ? Date.parse(end) - Date.parse(String(start)) : null;
    const replies = new Map<unknown, Row>();
    for (const message of table("support_messages").filter(row => row.from_operator).sort((a, b) =>
      String(a.created_at).localeCompare(String(b.created_at)) || String(a.id).localeCompare(String(b.id)))) {
      if (!replies.has(message.ticket_id)) replies.set(message.ticket_id, message);
    }
    const requests = recent("customer_requests").map<TimedRow>(row => ({ ...row, author: row.responded_by, ms: elapsed(row.created_at, row.responded_at) }));
    const tickets = recent("support_tickets").map<TimedRow>(row => {
      const reply = row.opened_by_operator ? undefined : replies.get(row.id);
      return { ...row, author: reply?.author_id, ms: elapsed(row.created_at, reply?.created_at) };
    });
    const availableTimes = (rows: TimedRow[]) => rows.flatMap(row => row.ms === null ? [] : [row.ms]);
    const average = (times: number[]) => times.length ? sum(times) / times.length : null;
    const summarize = (rows: TimedRow[]) => {
      const times = availableTimes(rows);
      const status = (value: string) => rows.filter(row => row.status === value).length;
      return { total: rows.length, open: status("open"), answered: status("answered"), closed: status("closed"), response_count: times.length, average_ms: average(times) };
    };
    const agents = [...new Set([...requests, ...tickets].filter(row => row.author && row.ms !== null).map(row => String(row.author)))].sort().map(id => {
      const requestTimes = availableTimes(requests.filter(row => row.author === id));
      const ticketTimes = availableTimes(tickets.filter(row => row.author === id));
      return { label: id === PREVIEW_OPERATOR_ID ? "administrador@exemplo.com.br" : `Operador …${id.slice(-6)}`,
        requests: requestTimes.length, request_average_ms: average(requestTimes), tickets: ticketTimes.length, ticket_average_ms: average(ticketTimes) };
    }).sort((a, b) => b.requests + b.tickets - (a.requests + a.tickets));
    const rank = (column: "category" | "store_id") => {
      const totals = new Map<string, number>();
      for (const ticket of tickets) if (!ticket.opened_by_operator) {
        const key = String(ticket[column] ?? "outro");
        totals.set(key, (totals.get(key) ?? 0) + 1);
      }
      return [...totals].map(([key, total]) => ({ key, total })).sort((a, b) => b.total - a.total || a.key.localeCompare(b.key)).slice(0, 8);
    };
    const stores = new Map(table("stores").map(row => [String(row.id), [row.name, row.city].filter(Boolean).join(" · ")]));
    return { data: { requests: summarize(requests), tickets: summarize(tickets), agents, categories: rank("category"),
      stores: rank("store_id").map(({ key, total }) => ({ label: stores.get(key) || "Loja", total })) } };
  }

  // Read-only fixtures for the customer list; never used for authenticated production data.
  if (name === "store_customer_neighborhoods" && scope) {
    return { data: [...new Set(mine("customers").map((row) => String(row.neighborhood ?? "").trim()).filter(Boolean))].sort().map((neighborhood) => ({ neighborhood })) };
  }
  if (name === "store_overdue_customers" && scope) {
    const sales = new Map(mine("sales").filter(row => row.status === "active").map(row => [row.id, appOf(row)?.customer_id]));
    const agreements = new Map(mine("agreements").filter(row => row.status === "active").map(row => [row.id, row.sale_id]));
    const overdue = new Map<unknown, { overdue_count: number; overdue_cents: number; oldest_due_on: string }>();
    const add = (item: Row, saleId: unknown) => {
      const customer = sales.get(saleId);
      if (!customer || !isOpen(item) || lateDays(item) <= 0) return;
      const due = String(item.due_on);
      const current = overdue.get(customer) ?? { overdue_count: 0, overdue_cents: 0, oldest_due_on: due };
      current.overdue_count++;
      current.overdue_cents += Number(item.amount_cents);
      if (due < current.oldest_due_on) current.oldest_due_on = due;
      overdue.set(customer, current);
    };
    for (const item of mine("installments")) if (!item.agreement_id) add(item, item.sale_id);
    for (const item of mine("agreement_installments")) add(item, agreements.get(item.agreement_id));
    const query = String(args.p_query ?? "").toLocaleLowerCase("pt-BR");
    const digits = /^[0-9./ -]+$/.test(query) ? query.replace(/\D/g, "") : "";
    const customers = mine("customers").flatMap(row => {
      const total = overdue.get(row.id);
      if (!total) return [];
      const days = daysBetween(today(), total.oldest_due_on);
      const name = String(row.full_name);
      if (days < Number(args.p_min_days ?? 0) || total.overdue_cents < Number(args.p_min_cents ?? 0)
        || (!name.toLocaleLowerCase("pt-BR").includes(query) && (digits.length < 3 || !String(row.cpf).includes(digits)))) return [];
      const contact = args.p_export ? {} : { cpf: row.cpf, phone: row.phone, neighborhood: row.neighborhood ?? null };
      return [{ ...total, ...contact, id: row.id, full_name: name, overdue_days: days }];
    }).sort((a, b) => a.full_name.localeCompare(b.full_name, "pt-BR") || String(a.id).localeCompare(String(b.id)));
    const page = args.p_export ? 1 : Math.min(Math.max(1, Number(args.p_page) || 1), Math.max(1, Math.ceil(customers.length / 20)));
    return { data: { page, count: customers.length, rows: args.p_export ? customers : customers.slice((page - 1) * 20, page * 20) } };
  }

  if (name === "store_customer_list" && scope) {
    if (args.p_store_id !== scope) return { data: [] };
    const query = String(args.p_query ?? "").trim().toLocaleLowerCase("pt-BR"), digits = query.replace(/\D/g, "");
    const filter = String(args.p_filter ?? ""), hood = String(args.p_neighborhood ?? "").trim().toLocaleLowerCase("pt-BR");
    const size = Math.min(200, Math.max(1, Number(args.p_page_size) || 50)), page = Math.max(1, Number(args.p_page) || 1);
    const sixMonthsAgo = new Date(`${today()}T12:00:00Z`); sixMonthsAgo.setUTCMonth(sixMonthsAgo.getUTCMonth() - 6);
    const rows = mine("customers").map((customer): Row & { purchase_count: number; spent_cents: number; is_late: boolean; open: boolean } => {
      const apps = mine("applications").filter((app) => app.customer_id === customer.id).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
      const sales = mine("sales").filter((sale) => apps.some((app) => app.id === sale.application_id));
      const installments = table("installments").filter((item) => sales.some((sale) => sale.id === item.sale_id && sale.status === "active") && isOpen(item));
      const agreements = table("agreements").filter((item) => item.status === "active" && sales.some((sale) => sale.id === item.sale_id && sale.status === "active"));
      const openAgreement = table("agreement_installments").some((item) => agreements.some((agreement) => agreement.id === item.agreement_id) && isOpen(item));
      const open = installments.length > 0 || openAgreement || sales.some((sale) => sale.status === "active" && Number(sale.entry_cents) > 0 && sale.entry_status === "pending");
      return { ...customer, purchase_count: sales.length, spent_cents: sum(sales.filter((sale) => sale.status !== "cancelled").map((sale) => Number(sale.sale_amount_cents))), is_late: installments.some((item) => String(item.due_on) < today()), last_status: apps[0]?.status ?? null, last_at: apps[0]?.created_at ?? null, application_count: apps.length, open };
    }).filter((row) => {
      const birth = String(row.birth_date ?? "");
      const matchesSegment = !filter || filter === "arquivados" || (filter === "atraso" && row.is_late) || (filter === "recorrentes" && row.purchase_count >= 2)
        || (filter === "aniversario" && birth.slice(5, 7) === today().slice(5, 7)) || (filter === "aniversario_hoje" && birth.slice(5) === today().slice(5))
        || (filter === "inativos" && String(row.last_at ?? row.created_at) < sixMonthsAgo.toISOString()) || (filter === "lembretes" && mine("store_customer_notes").some((note) => note.customer_id === row.id && !note.done && note.remind_on));
      return (filter === "arquivados" ? Boolean(row.archived_at) : !row.archived_at || row.open) && matchesSegment
        && (!query || String(row.full_name).toLocaleLowerCase("pt-BR").includes(query) || (digits.length >= 3 && [row.cpf, row.phone].some((value) => String(value).replace(/\D/g, "").includes(digits))))
        && (!hood || String(row.neighborhood ?? "").trim().toLocaleLowerCase("pt-BR") === hood)
        && (args.p_min_spent_cents == null || row.spent_cents >= Number(args.p_min_spent_cents))
        && (!args.p_tag || mine("store_customer_tags").some((item) => item.customer_id === row.id && (item.tags as string[]).some((name) => name.toLowerCase() === args.p_tag)));
    }).sort((a, b) => String(a.full_name).localeCompare(String(b.full_name), "pt-BR"));
    return { data: rows.slice((page - 1) * size, page * size).map((row) => ({ ...row, total_count: rows.length })) };
  }

  if (name === "operator_customer_contact_info" && !scope) {
    const customer = table("customers").find(row => row.id === args.p_customer_id);
    return { data: customer ? { phone: customer.phone, email: customer.email, history: [] } : null };
  }
  if (name === "customer_request_history_pages" && !scope) {
    const ids = Array.isArray(args.p_request_ids) ? args.p_request_ids : [];
    return { data: Object.fromEntries(ids.map(id => {
      const events = table("customer_request_events").filter(row => row.request_id === id).sort((a,b) => String(b.created_at).localeCompare(String(a.created_at)) || String(b.id).localeCompare(String(a.id)));
      const page = id === args.p_focus ? Math.max(1, Number(args.p_page) || 1) : 1;
      return [String(id), { count: events.length, items: events.slice((page - 1) * 20, page * 20) }];
    })) };
  }

  if (name === "support_center_page") {
    const term = String(args.p_query ?? "").trim().toLowerCase();
    const candidates = table("support_tickets").filter(inScope).flatMap(row => {
      const store = table("stores").find(item => item.id === row.store_id);
      const parent = table("stores").find(item => item.id === store?.parent_store_id);
      const application = table("applications").find(item => item.id === row.application_id);
      if (!scope && ((args.p_store_id && args.p_store_id !== row.store_id) ||
        (args.p_category && args.p_category !== (row.category ?? "outro")) ||
        (args.p_owner && args.p_owner !== row.assignee_id) ||
        (args.p_unassigned && row.assignee_id) || (args.p_priority && args.p_priority !== row.priority))) return [];
      if (term && ![row.subject, store?.name, store?.city, application?.protocol, row.id, "CH-" + String(row.id).slice(-8)].join(" ").toLowerCase().includes(term)) return [];
      return [{ ...row, store_name: store?.name, store_city: store?.city, parent_name: parent?.name, protocol: application?.protocol,
        category: row.category ?? "outro", unread: false, paused: false, paused_until: null,
      } as Row];
    });
    const counts = { responder: 0, aguardando: 0, pausados: 0, encerrados: 0, abertos: 0, todos: candidates.length };
    for (const row of candidates) {
      if (row.status === "open") counts.responder++;
      if (row.status === "answered") counts.aguardando++;
      if (row.status === "closed") counts.encerrados++;
      else counts.abertos++;
    }
    const visible = candidates.filter(row => args.p_filter === "todos" ||
      (args.p_filter === "responder" && row.status === "open") ||
      (args.p_filter === "aguardando" && row.status === "answered") ||
      (args.p_filter === "encerrados" && row.status === "closed") ||
      (args.p_filter === "abertos" && row.status !== "closed"));
    const rank = (row: Row) => !scope && row.status === "open" ? row.priority === "alta" ? 0 : 1 : 2;
    visible.sort((a, b) => rank(a) - rank(b) || (rank(a) < 2
      ? String(a.last_message_at).localeCompare(String(b.last_message_at))
      : String(b.last_message_at).localeCompare(String(a.last_message_at))) || String(b.id).localeCompare(String(a.id)));
    const size = Number(args.p_page_size) || 20;
    const offset = (Number(args.p_page || 1) - 1) * size;
    return { data: { items: visible.slice(offset, offset + size), count: visible.length, counts } };
  }

  if (name === "support_inbox_page" || ((name === "customer_request_inbox_page" || name === "operator_customer_request_inbox") && !scope)) {
    const support = name === "support_inbox_page";
    const query = String(args.p_query ?? "").trim().toLowerCase();
    const filter = String(args.p_filter ?? "abertos");
    const rows = table(support ? "support_tickets" : "customer_requests").filter(inScope).filter(row => {
      const store = table("stores").find(store => store.id === row.store_id);
      const sale = table("sales").find(sale => sale.id === row.sale_id);
      const app = table("applications").find(app => app.id === (support ? row.application_id : sale?.application_id));
      const stateMatches = filter === "todos" || (filter === "abertos" && (support ? row.status !== "closed" : row.status === "open")) || (filter === "encerrados" && (row.status === "closed" || (!support && row.status === "cancelled"))) || (filter === "respondidos" && row.status === "answered") || (filter === "nao-reconhece" && row.kind === "nao_reconheco");
      const text = [row.subject, row.customer_name, row.cpf, row.message, store?.name, app?.protocol].filter(Boolean).join(" ").toLowerCase();
      const cpfQuery = /^[\d.\s-]+$/.test(query) ? query.replace(/\D/g, "") : "";
      return stateMatches && (!query || text.includes(query) || (cpfQuery.length >= 3 && String(row.cpf ?? "").includes(cpfQuery)));
    });
    const orderKey = support ? "last_message_at" : "created_at";
    rows.sort((a, b) => String(b[orderKey]).localeCompare(String(a[orderKey])) || String(b.id).localeCompare(String(a.id)));
    const size = Math.min(100, Math.max(1, Number(args.p_page_size) || 50));
    const page = Math.min(1_000_000, Math.max(1, Number(args.p_page) || 1));
    const items = rows.slice((page - 1) * size, page * size).map(row => support ? { ...row, first_reply_at: table("support_messages").filter(message => message.ticket_id === row.id && message.from_operator).map(message => String(message.created_at)).sort()[0] ?? null } : row);
    if (name === "operator_customer_request_inbox") {
      const selected = table("customer_requests").find(row => row.id === args.p_request_id) ?? null;
      const active = selected ?? items[0];
      const contacts = active ? table("customers").filter(row => row.cpf === active.cpf)
        .sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)) || String(b.id).localeCompare(String(a.id)))
        .slice(0, 5).map(({ id, phone }) => ({ id, phone })) : [];
      return { data: { items, count: rows.length, selected, contacts } };
    }
    return { data: { items, count: rows.length } };
  }

  // Fictitious second unit and a pending request, only to show the "Minhas unidades" screen in the demo.
  if (name === "my_units" && scope) {
    const store = table("stores").find((row) => row.id === scope);
    const soon = new Date(Date.now() + 20 * 86_400_000).toISOString().slice(0, 10);
    const base = { role: networkAdmin ? "store_admin" : "store_staff", active: true, blocked: false, open_fees: 0, overdue_fees: 0 };
    return { data: [
      { ...base, store_id: scope, name: store?.name ?? "Loja", city: "São Paulo", state: "SP", is_first: true, billing: "ok", billing_start: null },
      { ...base, store_id: exampleBranch, name: "Loja Exemplo · Shopping", city: "Campinas", state: "SP", is_first: false, billing: "trial", billing_start: soon },
    ] };
  }
  if (name === "my_unit_requests" && scope) {
    return { data: [{ id: "00000000-0000-4000-8000-0000000000c3", name: "Loja Exemplo · Norte", city: "Guarulhos", state: "SP", status: "pending", reason: null, submitted_at: new Date().toISOString() }] };
  }

  if (name === "store_member_emails") {
    if (scope && scope !== args.p_store_id) return null;
    return { data: memberEmails(args.p_store_id).map((row) => ({ user_id: row.user_id, email: row.email })) };
  }

  if (name === "store_reporting_team" && scope) {
    return { data: memberEmails(scope).map((row) => ({ user_id: row.user_id, name: String(row.email ?? "Pessoa da loja").split("@")[0], email: args.p_report === "performance" ? row.email : null, active: row.active })) };
  }
  if (name === "store_member_access") {
    if (scope && scope !== args.p_store_id) return null;
    return { data: memberEmails(args.p_store_id).map((row, index) => ({ user_id: row.user_id, email: row.email, invited_at: row.created_at, last_sign_in_at: daysAgoIso(index * 2 + 0.1) })) };
  }

  // Preview has no extra-unit links.
  // Demonstration of the consolidated view and of the team of an extra unit (fictitious figures; nothing is real).
  if (name === "owner_units_summary" && scope) {
    const store = table("stores").find((row) => row.id === scope);
    const units = [
      { store_id: scope, name: store?.name ?? "Loja", city: "São Paulo", state: "SP", is_first: true, sales_count: 12, sales_cents: 4_580_000, sales_cancelled_count: 1, applications_waiting: 3, advances_open_count: 2, advances_open_cents: 812_000, advances_completed_count: 7, advances_completed_cents: 2_960_000, advances_review_count: 0 },
      { store_id: "00000000-0000-4000-8000-0000000000b2", name: "Loja Exemplo · Shopping", city: "Campinas", state: "SP", is_first: false, sales_count: 0, sales_cents: 0, sales_cancelled_count: 0, applications_waiting: 0, advances_open_count: 0, advances_open_cents: 0, advances_completed_count: 0, advances_completed_cents: 0, advances_review_count: 0 },
    ];
    return { data: args.p_store ? units.filter((row) => row.store_id === args.p_store) : units };
  }
  if (name === "unit_team_candidates") return { data: [{ user_id: "00000000-0000-4000-8000-0000000000d1", email: "ana@exemplo.invalid", display_name: "Ana (exemplo)", units: "Loja Exemplo" }] };
  if (name === "store_team_is_centralized") return { data: false };
  if (name === "unit_staff_scope") return { data: [{ user_id: "00000000-0000-4000-8000-0000000000d2", other_units: 1 }] };
  if (name === "unit_linked_access") return { data: [{ user_id: "00000000-0000-4000-8000-0000000000d2", email: "bruno@exemplo.invalid", role: "store_staff", staff_profile: "vendedor", staff_permissions: {}, display_name: "Bruno (exemplo)", active: true, linked_at: new Date(Date.now() - 5 * 86_400_000).toISOString(), last_sign_in_at: null }] };

  if (name === "access_review_status") return { data: { reviewed_at: null, due_at: null, due: true } };
  if (name === "store_billing_block") return { data: false };
  if (name === "record_data_export") return { data: args.p_full_document !== true };
  if (name === "store_effective_fees") return { data: [{ commission_rate_bps: 500, monthly_fee_cents: 9990 }] };
  if (name === "store_commission_in_price_available") return { data: true };
  if (name === "store_commission_in_price_enabled") return { data: true };
  // This fictitious dataset has no credit offers. Never call the real service in preview.
  if ((name === "store_customer_preapprovals" || name === "store_preapproval_list" || name === "store_company_preapproval_list") && scope) return { data: [] };
  if (name === "my_max_installments" && scope) {
    const settings = table("platform_settings")[0];
    const segment = String(table("stores").find(row => row.id === scope)?.segment ?? "");
    return { data: (settings.max_installments_by_segment as Record<string, number> | undefined)?.[segment] ?? settings.max_installments };
  }
  if (name === "public_simulation_rates") {
    const settings = table("platform_settings")[0];
    return { data: { monthly_bps: settings.default_addon_rate_bps, weekly_bps: settings.default_weekly_rate_bps, fortnightly_bps: settings.default_fortnightly_rate_bps, max_installments: settings.max_installments } };
  }
  if (name === "application_document_access" && scope) {
    const application = mine("applications").find((row) => row.id === args.p_application_id);
    if (!application) return null;
    // A draft only has the store's own look at the photos it took.
    const base = Date.parse(String(application.submitted_at ?? application.updated_at));
    const access = (minutes: number, document_type: string, actor: string, actor_kind: string) => ({ accessed_at: new Date(base + minutes * 60_000).toISOString(), document_type, actor, actor_kind });
    const rows = [access(-1, "identity", "responsavel@exemplo.com.br", "store")];
    if (application.status !== "submitted") rows.push(access(6, "identity", "Operador CredCompras", "operator"), access(8, "bank_statement", "Operador CredCompras", "operator"), access(11, "payslip", "Operador CredCompras", "operator"));
    return { data: rows.reverse() };
  }

  if (name === "store_approved_waiting_count" && scope) return { data: 2 };
  if (name === "store_insights" && scope) {
    const days = Math.min(Math.max(Number(args.p_days) || 30, 7), 365);
    const since = daysAgoIso(days);
    const applications = mine("applications");
    const customers = table("customers");
    const forms = mine("pre_applications").filter((row) => String(row.created_at) >= since);
    const submitted = applications.filter((row) => row.submitted_at && String(row.submitted_at) >= since);
    const sales = liveSales().filter((row) => String(row.created_at) >= since);
    const products = new Map<string, { product: string; count: number; cents: number }>();
    for (const sale of sales) {
      const product = String(appOf(sale)?.sale_description ?? "sem descrição").trim().toLowerCase();
      const item = products.get(product) ?? { product, count: 0, cents: 0 };
      products.set(product, { product, count: item.count + 1, cents: item.cents + Number(sale.sale_amount_cents) });
    }
    const countBy = (key: (row: Row) => number) => submitted.reduce<Record<string, number>>((result, row) => ({ ...result, [key(row)]: (result[key(row)] ?? 0) + 1 }), {});
    const month = `${today().slice(0, 7)}-01`;
    const monthSales = liveSales().filter((row) => brazilDay(row.created_at) >= month);
    const doneBy = (userId: string | null) => sum(monthSales.filter((sale) => userId === null || appOf(sale)?.created_by === userId).map((sale) => Number(sale.sale_amount_cents)));
    const members = memberEmails(scope).filter((row) => row.active);
    return { data: {
      days,
      forms: forms.length,
      forms_converted: forms.filter((form) => applications.some((app) => customers.find((row) => row.id === app.customer_id)?.cpf === form.cpf && app.submitted_at && String(app.submitted_at) >= String(form.created_at))).length,
      submitted: submitted.length,
      sales: sales.length,
      avg_ticket_cents: sales.length ? Math.round(sum(sales.map((row) => Number(row.sale_amount_cents))) / sales.length) : 0,
      avg_installments: sales.length ? Math.round(sum(sales.map((row) => Number(row.installment_count))) / sales.length * 10) / 10 : 0,
      top_products: [...products.values()].sort((a, b) => b.count - a.count).slice(0, 5),
      by_hour: countBy((row) => brazilHour(row.submitted_at)),
      by_weekday: countBy((row) => new Date(`${brazilDay(row.submitted_at)}T12:00:00Z`).getUTCDay()),
      month_sales_cents: doneBy(null),
      // Fictitious goals for this month: the store and each active member.
      goals: [{ user_id: null, target_cents: 1_500_000 }, ...members.map((row, index) => ({ user_id: row.user_id, target_cents: index === 0 ? 800_000 : 600_000 }))]
        .map((goal) => ({ ...goal, done_cents: doneBy(goal.user_id as string | null) })),
    } };
  }

  if (name === "store_finance_period" && scope) {
    const first = String(args.p_from);
    const last = String(args.p_to);
    const duration = Math.round((Date.parse(last) - Date.parse(first)) / 86_400_000) + 1;
    const rows = [
      { period: "current", starts_on: first, ends_on: last },
      { period: "previous", starts_on: addDays(first, -duration), ends_on: addDays(first, -1) },
    ];
    const paid = (row: Row) => Number(row.paid_amount_cents ?? row.amount_cents);
    return { data: rows.map(window => {
      const inRange = (value: unknown) => {
        if (!value) return false;
        const day = brazilDay(value);
        return day >= window.starts_on && day <= window.ends_on;
      };
      return { ...window,
        retail_cents: sum(mine("store_retail_sales").filter(row => inRange(row.paid_at)).map(row => Number(row.total_cents))),
        payout_cents: sum(mine("store_payouts").filter(row => row.status === "completed" && inRange(row.completed_at)).map(row => Number(row.amount_cents))),
        paid_cents: sum(mine("sales").filter(row => row.entry_status === "paid" && inRange(row.entry_paid_at)).map(row => Number(row.entry_cents)))
          + sum(mine("installments").filter(row => row.status === "paid" && inRange(row.paid_at)).map(paid))
          + sum(mine("agreement_installments").filter(row => row.status === "paid" && inRange(row.paid_at)).map(paid)),
        sales_cents: sum(liveSales().filter(row => inRange(row.created_at)).map(row => Number(row.sale_amount_cents))),
      };
    }) };
  }

  if (name === "store_unit_goals" && scope) {
    const month = String(args.p_month).slice(0, 7);
    const inMonth = (at: unknown) => Boolean(at) && brazilDay(at).slice(0, 7) === month;
    const sales = liveSales().filter(row => inMonth(row.created_at));
    const decisions = mine("application_decisions").filter(row => (row.action === "approved" || row.action === "rejected") && inMonth(row.created_at));
    const goal = mine("store_goals").find(row => row.user_id == null && row.month === args.p_month);
    return { data: { sales_cents: sum(sales.map(row => Number(row.sale_amount_cents))), target_sales_cents: goal?.target_cents ?? null,
      decided: decisions.length, approved: decisions.filter(row => row.action === "approved").length, target_approval_bps: null } };
  }

  if (name === "store_cash_forecast" && scope) {
    const from = String(args.p_from), to = String(args.p_to);
    const dates = new Map<string, { day: string; advances_cents: number; fees_cents: number; estimated_cents: number; topups_cents: number; unknown_fees: number }>();
    const add = (date: string, kind: "advances_cents" | "fees_cents" | "topups_cents", value: unknown) => {
      if (date < from || date > to) return;
      const row = dates.get(date) ?? { day: date, advances_cents: 0, fees_cents: 0, estimated_cents: 0, topups_cents: 0, unknown_fees: 0 };
      row[kind] += Number(value);
      dates.set(date, row);
    };
    let undated = 0, overdue = 0;
    for (const row of mine("store_payouts").filter(row => ["awaiting_approval", "pending", "processing", "failed"].includes(String(row.status)))) {
      const expected = Date.parse(String(row.approved_at ?? "")) + 86_400_000;
      if (["pending", "processing"].includes(String(row.status)) && expected >= Date.now()) add(brazilDay(new Date(expected)), "advances_cents", row.amount_cents);
      else undated += Number(row.amount_cents);
    }
    for (const row of mine("store_fees").filter(row => row.status === "open")) {
      const due = String(row.due_on);
      if (due < today()) overdue += Number(row.amount_cents);
      else add(due, "fees_cents", row.amount_cents);
    }
    for (const row of mine("store_credit_topups").filter(row => row.status === "open" && row.pix_copy_paste && Date.parse(String(row.charge_expires_at)) > Date.now()))
      add(brazilDay(row.charge_expires_at), "topups_cents", row.amount_cents);
    return { data: { can_advances: true, can_fees: true, can_topups: true, undated_advances_cents: undated, overdue_fees_cents: overdue,
      days: [...dates.values()].sort((a, b) => a.day.localeCompare(b.day)) } };
  }

  if (name === "store_cash_register" && scope) return { data: { active: null, rows: [], count: 0, page: 1 } };

  if (name === "store_daily_cash" && scope && args.p_store_id === scope) {
    const day = String(args.p_day ?? today());
    const onDay = (value: unknown) => Boolean(value) && brazilDay(value) === day;
    const total = (rows: Row[], amount: (row: Row) => number) => ({ count: rows.length, amount_cents: sum(rows.map(amount)) });
    const methods = (rows: Row[], key: string, amount: (row: Row) => number) => {
      const groups = new Map<string, Row[]>();
      for (const row of rows) { const method = String(row[key] ?? "other"); groups.set(method, [...(groups.get(method) ?? []), row]); }
      return [...groups].map(([method, items]) => ({ method, ...total(items, amount) }));
    };
    const sold = liveSales().filter(row => onDay(row.created_at));
    const entries = mine("sales").filter(row => row.entry_status === "paid" && onDay(row.entry_paid_at));
    const installments = mine("installments").filter(row => row.status === "paid" && onDay(row.paid_at));
    const paidAmount = (row: Row) => Number(row.paid_amount_cents ?? row.amount_cents);
    const sellers = new Map<string, Row[]>();
    const members = memberEmails(scope);
    for (const sale of sold) {
      const id = String(appOf(sale)?.created_by ?? ""); sellers.set(id, [...(sellers.get(id) ?? []), sale]);
    }
    return { data: {
      day,
      sales: { ...total(sold, row => Number(row.sale_amount_cents)), entry_cents: sum(sold.map(row => Number(row.entry_cents))) },
      entries: methods(entries, "entry_paid_method", row => Number(row.entry_cents)),
      installments: methods(installments, "paid_method", paidAmount),
      agreement_installments: total(mine("agreement_installments").filter(row => row.status === "paid" && onDay(row.paid_at)), paidAmount),
      cancellations: total(mine("sales").filter(row => row.status === "cancelled" && mine("audit_events").some(event => event.event_type === "sale.cancelled" && onDay(event.created_at) && (event.details as Row | null)?.sale_id === row.id)), row => Number(row.sale_amount_cents)),
      payouts_created: total(mine("store_payouts").filter(row => row.status !== "cancelled" && onDay(row.created_at)), row => Number(row.amount_cents)),
      payouts_completed: total(mine("store_payouts").filter(row => row.status === "completed" && onDay(row.completed_at)), row => Number(row.amount_cents)),
      retail_sales: (() => { const retail = mine("store_retail_sales").filter(row => onDay(row.paid_at)); return { ...total(retail, row => Number(row.total_cents)), methods: methods(retail, "payment_method", row => Number(row.total_cents)) }; })(),
      sellers: [...sellers].map(([id, rows]) => { const member = members.find(row => row.user_id === id); return { name: String(member?.display_name ?? member?.email ?? "Sem vendedor"), ...total(rows, row => Number(row.sale_amount_cents)) }; }).sort((a, b) => b.amount_cents - a.amount_cents),
    } };
  }

  if (name === "store_team_performance" && scope) {
    const from = String(args.p_from ?? "");
    const to = String(args.p_to ?? today());
    const inRange = (iso: unknown) => Boolean(iso) && brazilDay(iso) >= from && brazilDay(iso) <= to;
    const applications = mine("applications").filter((row) => inRange(row.submitted_at));
    const sales = liveSales().filter((row) => inRange(row.created_at));
    return { data: memberEmails(scope).map((member) => {
      const sent = applications.filter((row) => row.created_by === member.user_id);
      const sold = sales.filter((sale) => appOf(sale)?.created_by === member.user_id);
      return {
        user_id: member.user_id, email: member.email, role: member.role, applications: sent.length,
        approved: sent.filter((row) => row.status === "approved" || row.status === "sale_completed").length,
        rejected: sent.filter((row) => row.status === "rejected").length,
        sales: sold.length, sales_cents: sum(sold.map((row) => Number(row.sale_amount_cents))),
      };
    }) };
  }

  if (name === "store_benchmarks" && scope) {
    const day = today();
    const since90 = daysAgoIso(90);
    const decided = mine("applications").filter((row) => row.submitted_at && String(row.submitted_at) >= since90 && ["approved", "sale_completed", "rejected"].includes(String(row.status)));
    const approved = decided.filter((row) => row.status !== "rejected").length;
    const recent = liveSales().filter((row) => String(row.created_at) >= since90);
    const reasons = new Map<string, number>();
    for (const row of mine("application_decisions").filter((item) => item.action === "rejected" && String(item.created_at) >= daysAgoIso(180))) reasons.set(String(row.reason), (reasons.get(String(row.reason)) ?? 0) + 1);
    const approvedApps = new Set(mine("applications").filter((row) => row.status === "approved").map((row) => row.id));
    const month = `${day.slice(0, 7)}-01`;
    const lastMonth = `${addDays(month, -1).slice(0, 7)}-01`;
    const lastMonthSameDay = `${lastMonth.slice(0, 8)}${day.slice(8)}`;
    const soldBetween = (start: string, end: string) => sum(liveSales().filter((row) => brazilDay(row.created_at) >= start && brazilDay(row.created_at) <= end).map((row) => Number(row.sale_amount_cents)));
    const open = mine("installments").filter((row) => isOpen(row) && !row.agreement_id && String(row.due_on) >= day);
    const receivable = (months: number) => sum(open.filter((row) => String(row.due_on) <= monthEnd(months)).map(storeShare));
    return { data: {
      segment: "Eletro e móveis",
      store_ticket_cents: recent.length ? Math.round(sum(recent.map((row) => Number(row.sale_amount_cents))) / recent.length) : 0,
      segment_ticket_cents: 142_000,
      store_approval: decided.length ? approved / decided.length : null,
      segment_approval: 0.68,
      refusal_reasons: [...reasons.entries()].map(([reason, count]) => ({ reason, count })),
      approvals_expiring: mine("application_decisions").filter((row) => row.action === "approved" && approvedApps.has(row.application_id) && String(row.valid_until) >= day && String(row.valid_until) <= addDays(day, 3)).length,
      month_to_date_cents: soldBetween(month, day),
      last_month_same_day_cents: soldBetween(lastMonth, lastMonthSameDay),
      receivable_30: receivable(1), receivable_60: receivable(2), receivable_90: receivable(3),
    } };
  }

  if (name === "store_receivables_calendar" && scope) {
    const day = today();
    const items = [
      ...mine("installments").filter((row) => isOpen(row) && !row.agreement_id).map((row) => ({ due_on: String(row.due_on), cents: storeShare(row) })),
      ...mine("agreements").filter((row) => row.status === "active").flatMap((agreement) => {
        const open = mine("agreement_installments").filter((row) => row.agreement_id === agreement.id && row.status === "open");
        return open.map((row) => ({ due_on: String(row.due_on), cents: Math.round(Number(agreement.store_share_cents) / Math.max(open.length, 1)) }));
      }),
    ];
    const groups = new Map<string, { month: string; late: boolean; cents: number; items: number }>();
    for (const item of items) {
      const key = `${item.due_on.slice(0, 7)}-01|${item.due_on < day}`;
      const group = groups.get(key) ?? { month: `${item.due_on.slice(0, 7)}-01`, late: item.due_on < day, cents: 0, items: 0 };
      groups.set(key, { ...group, cents: group.cents + item.cents, items: group.items + 1 });
    }
    return { data: [...groups.values()].sort((a, b) => a.month.localeCompare(b.month) || Number(a.late) - Number(b.late)) };
  }

  if (name === "store_portfolio_history" && scope) {
    const original = previewRpc("store_portfolio_health", { p_days: 30 }, scope, networkAdmin)?.data as Row | undefined;
    const [year, month] = today().split("-").map(Number);
    return { data: { current: { open_cents: original?.open_cents ?? 0, overdue_cents: original?.overdue_cents ?? 0,
      late_customers: original?.late_customers ?? 0 }, months: Array.from({ length: 12 }, (_, offset) => ({
      month: new Date(Date.UTC(year, month - 1 - offset, 1)).toISOString().slice(0, 10),
      captured_at: null, open_cents: null, overdue_cents: null, late_customers: null,
    })) } };
  }

  if ((name === "store_portfolio_health" || name === "store_sales_report") && scope) {
    const days = [30, 90, 180].includes(Number(args.p_days)) ? Number(args.p_days) : 30;
    const day = today();
    const report = name === "store_sales_report";
    const first = String(args.p_from ?? ""), last = String(args.p_to ?? "");
    const length = report ? Math.round((Date.parse(last) - Date.parse(first)) / 86_400_000) + 1 : 0;
    const applications = mine("applications");
    const decisions = mine("application_decisions");
    const saleDay = (at: unknown) => at ? brazilDay(at) : "";
    const period = (offset: number) => {
      const start = daysAgoIso(days * (offset + 1));
      const end = daysAgoIso(days * offset);
      const beginDay = report && offset ? addDays(first, -length) : first;
      const endDay = report && offset ? addDays(first, -1) : last;
      const within = (iso: unknown) => report ? saleDay(iso) >= beginDay && saleDay(iso) <= endDay : Boolean(iso) && String(iso) >= start && String(iso) < end;
      const sent = applications.filter((row) => within(row.submitted_at));
      const minutes = sent.flatMap((app) => {
        const first = decisions.filter((row) => row.application_id === app.id).map((row) => String(row.created_at)).sort()[0];
        return first && (!report || first >= String(app.submitted_at)) ? [(Date.parse(first) - Date.parse(String(app.submitted_at))) / 60_000] : [];
      });
      const sold = liveSales().filter((row) => within(row.created_at));
      return {
        offset, submitted: sent.length, approved: sent.filter(row => row.status === "approved" || row.status === "sale_completed" || (report && row.status === "expired")).length,
        rejected: sent.filter((row) => row.status === "rejected").length, sales: sold.length, sales_cents: sum(sold.map((row) => Number(row.sale_amount_cents))),
        avg_minutes: minutes.length ? Math.round(sum(minutes) / minutes.length) : null,
      };
    };
    if (report) {
      const inPeriod = (at: unknown) => saleDay(at) >= first && saleDay(at) <= last;
      const credit = liveSales().filter(row => inPeriod(row.created_at));
      const retail = mine("store_retail_sales").filter(row => inPeriod(row.paid_at));
      const sent = applications.filter(row => inPeriod(row.submitted_at));
      const forms = mine("pre_applications").filter(row => inPeriod(row.created_at));
      const segment = String(table("stores").find(row => row.id === scope)?.segment ?? "Sem segmento");
      const sellers = new Map(memberEmails(scope).map(member => [member.user_id, String(member.display_name ?? "Sem vendedor identificado")]));
      const retailIds = new Set(retail.map(row => row.id));
      const groups = new Map<string, { dimension: string; channel: string; label: string; quantity: number; amount_cents: number }>();
      const add = (dimension: string, channel: string, label: string, quantity: number, value: number) => {
        const key = JSON.stringify([dimension, channel, label]);
        const group = groups.get(key) ?? { dimension, channel, label, quantity: 0, amount_cents: 0 };
        group.quantity += quantity; group.amount_cents += value; groups.set(key, group);
      };
      const countBy = (key: (row: Row) => number) => sent.reduce<Record<number, number>>((totals, row) => {
        const value = key(row); totals[value] = (totals[value] ?? 0) + 1; return totals;
      }, {});
      const current = period(0);
      const retailCents = sum(retail.map(row => Number(row.total_cents)));
      add("segment", "credit", segment, current.sales, current.sales_cents);
      add("segment", "retail", segment, retail.length, retailCents);
      for (const row of credit) {
        const app = appOf(row);
        add("product", "credit", String(app?.sale_description ?? "").trim().toLocaleLowerCase("pt-BR") || "Sem descrição", 1, Number(row.sale_amount_cents));
        if (networkAdmin) add("seller", "credit", sellers.get(app?.created_by) ?? "Sem vendedor identificado", 1, Number(row.sale_amount_cents));
      }
      if (networkAdmin) for (const row of retail)
        add("seller", "retail", sellers.get(row.sold_by) ?? "Sem vendedor identificado", 1, Number(row.total_cents));
      for (const item of mine("store_retail_sale_items").filter(item => retailIds.has(item.sale_id)))
        add("product", "retail", String(item.product_name), Number(item.quantity), Number(item.total_cents));
      const commission = sum(credit.map(row => Number(row.commission_cents ?? 0)));
      const fees = sum(mine("store_fees").filter(row => row.kind === "monthly" && ["open", "paid"].includes(String(row.status))
        && String(row.reference_month) >= first && String(row.reference_month) <= last).map(row => Number(row.amount_cents)));
      const consultations = sum(mine("bureau_consultations").filter(row => row.source === "store" && !row.sandbox && inPeriod(row.finished_at))
        .map(row => Number(row.charged_cents ?? 0) - Number(row.refunded_cents ?? 0)));
      return { data: { periods: [current, period(1)], groups: [...groups.values()].sort((a, b) => a.label.localeCompare(b.label, "pt-BR")),
        financial_result: { credit_cents: current.sales_cents, retail_cents: retailCents, commission_cents: commission, fee_cents: fees,
          consultation_cents: consultations, result_cents: current.sales_cents + retailCents - commission - fees - consultations }, insights: {
        forms: forms.length, forms_converted: forms.filter(form => sent.some(row => String(row.submitted_at) >= String(form.created_at)
          && table("customers").find(customer => customer.id === row.customer_id)?.cpf === form.cpf)).length,
        submitted: sent.length, sales: current.sales, avg_ticket_cents: current.sales ? Math.round(current.sales_cents / current.sales) : 0,
        avg_installments: current.sales ? Math.round(sum(credit.map(row => Number(row.installment_count ?? 0))) * 10 / current.sales) / 10 : 0,
        by_hour: countBy(row => brazilHour(row.submitted_at)), by_weekday: countBy(row => new Date(`${saleDay(row.submitted_at)}T12:00:00Z`).getUTCDay()),
      } } };
    }
    const open = mine("installments").filter(isOpen);
    const overdue = open.filter((row) => String(row.due_on) < day);
    const lateCustomers = new Set(overdue.map((row) => appOf(table("sales").find((sale) => sale.id === row.sale_id) ?? {})?.customer_id));
    return { data: { days, open_cents: cents(open), overdue_cents: cents(overdue), late_customers: lateCustomers.size, periods: [period(0), period(1)] } };
  }

  if ((name === "store_repurchase_candidates" || name === "store_repurchase_list") && scope) {
    const day = today();
    const byCustomer = new Map<unknown, Row[]>();
    for (const sale of mine("sales").filter((row) => row.status === "active")) {
      const customerId = appOf(sale)?.customer_id;
      byCustomer.set(customerId, [...(byCustomer.get(customerId) ?? []), sale]);
    }
    return { data: [...byCustomer.entries()].flatMap(([customerId, sales]) => {
      const items = mine("installments").filter((row) => sales.some((sale) => sale.id === row.sale_id) && row.status !== "cancelled");
      const paid = items.filter((row) => row.status === "paid").length;
      const late = items.some((row) => isOpen(row) && !row.agreement_id && String(row.due_on) < day);
      const customer = table("customers").find((row) => row.id === customerId);
      if (late || !customer || paid * 2 < items.length) return [];
      return [{
        customer_id: customerId, full_name: customer.full_name, phone: customer.phone, purchases: sales.length, paid, total: items.length,
        open_cents: cents(items.filter(isOpen)), last_sale_at: sales.map((row) => String(row.created_at)).sort().at(-1),
        ...(name === "store_repurchase_list" ? { contacted_at: null } : {}),
      }];
    }) };
  }

  if (!scope && (name === "operator_billing_installment_page" || name === "operator_billing_reminder_page")) {
    const isInstallment = name === "operator_billing_installment_page";
    const query = String(args.p_query ?? "").slice(0, 100).toLocaleLowerCase("pt-BR");
    const filter = args.p_filter;
    const start = String(args.p_today);
    const end = isInstallment ? addDays(start, 7) : "";
    const targetInstallment = (job: Row) => table("installments").find((item) => item.id === job.installment_id && item.store_id === job.store_id);
    const agreementSaleId = (job: Row) => {
      const item = table("agreement_installments").find((row) => row.id === job.agreement_installment_id && row.store_id === job.store_id);
      return item ? table("agreements").find((row) => row.id === item.agreement_id && row.store_id === job.store_id)?.sale_id : undefined;
    };
    const matches = (row: Row) => {
      if (!inScope(row)) return false;
      if (isInstallment) {
        const dueOn = String(row.due_on);
        if (args.p_day && dueOn !== args.p_day) return false;
        if (filter === "abertas" && !isOpen(row)) return false;
        if (filter === "cobrar" && (!isOpen(row) || dueOn > addDays(start, 30))) return false;
        if (filter === "futuras" && (!isOpen(row) || dueOn <= addDays(start, 30))) return false;
        if (filter === "vencidas" && (!isOpen(row) || dueOn >= start)) return false;
        if (filter === "semana" && (!isOpen(row) || dueOn < start || dueOn > end)) return false;
        if (filter === "proximas" && (!isOpen(row) || dueOn < start)) return false;
        // Period: payment date for paid installments, due date for the others (like the database).
        const periodDay = filter === "pagas" ? (row.paid_at ? brazilDay(row.paid_at) : "") : dueOn;
        if (args.p_from && periodDay < String(args.p_from)) return false;
        if (args.p_to && periodDay > String(args.p_to)) return false;
        if (filter === "sem-boleto" && (row.status !== "scheduled" || row.boleto_url != null)) return false;
        if (filter === "pagas" && row.status !== "paid") return false;
      } else if ((args.p_status && row.status !== args.p_status) || (args.p_channel && row.channel !== args.p_channel)) {
        return false;
      }
      if (!query) return true;
      const saleId = isInstallment ? row.sale_id : targetInstallment(row)?.sale_id ?? agreementSaleId(row);
      const sale = table("sales").find((item) => item.id === saleId && item.store_id === row.store_id);
      const application = sale ? appOf(sale) : undefined;
      const customer = application ? table("customers").find((item) => item.id === application.customer_id && item.store_id === row.store_id) : undefined;
      const store = table("stores").find((item) => item.id === row.store_id);
      return [customer?.full_name, application?.protocol, store?.name].some((item) => typeof item === "string" && item.toLocaleLowerCase("pt-BR").includes(query));
    };
    const dateColumn = isInstallment ? "due_on" : "scheduled_on";
    const ascending = isInstallment ? filter !== "pagas" && filter !== "todas" : ["scheduled", "sending"].includes(String(args.p_status));
    const rows = table(isInstallment ? "installments" : "notification_jobs").filter(matches).sort((a, b) => {
      const byDate = String(a[dateColumn]).localeCompare(String(b[dateColumn]));
      return (ascending ? byDate : -byDate) || String(a.id).localeCompare(String(b.id));
    });
    const page = Math.min(Math.max(1, Number(args.p_page) || 1), Math.max(1, Math.ceil(rows.length / 50)));
    return { data: { page, total: rows.length, rows: rows.slice((page - 1) * 50, page * 50) } };
  }

  if (!scope && name === "operator_billing_agenda") {
    const from = String(args.p_from), until = addDays(from, 34);
    const totals = new Map<string, { due_on: string; installment_count: number; amount_cents: number }>();
    for (const row of table("installments").filter(inScope).filter(isOpen)) {
      const day = String(row.due_on);
      if (day < from || day > until) continue;
      const entry = totals.get(day) ?? { due_on: day, installment_count: 0, amount_cents: 0 };
      entry.installment_count++;
      entry.amount_cents += Number(row.amount_cents);
      totals.set(day, entry);
    }
    return { data: [...totals.values()] };
  }

  if (!scope && name === "operator_billing_reminder_totals") {
    const since = daysAgoIso(7);
    const totals = new Map<string, { metric: string; dimension: string; total: number }>();
    for (const job of table("notification_jobs")) {
      const metric = String(job.status);
      const dimension = metric === "scheduled" ? String(job.reminder_kind) : String(job.channel);
      if (metric !== "scheduled" && (!(metric === "sent" || metric === "failed") || String(job.updated_at) < since)) continue;
      const key = [metric, dimension].join(":");
      const entry = totals.get(key) ?? { metric, dimension, total: 0 };
      entry.total++;
      totals.set(key, entry);
    }
    return { data: [...totals.values()] };
  }

  if (name === "operator_receivables_summary") {
    const day = today();
    const groups = new Map<string, Row[]>();
    for (const row of table("installments").filter(inScope)) {
      if (args.p_store_id && row.store_id !== args.p_store_id) continue;
      const view = row.status === "paid" ? "pagos" : row.status === "cancelled" ? "" : String(row.due_on) < day ? "atrasados" : "proximos";
      const periodDay = row.status === "paid" ? (row.paid_at ? brazilDay(row.paid_at) : "") : String(row.due_on);
      if (!view || (args.p_from && periodDay < String(args.p_from)) || (args.p_to && periodDay > String(args.p_to))) continue;
      const key = `${row.store_id}|${view}`;
      groups.set(key, [...(groups.get(key) ?? []), row]);
    }
    return { data: [...groups].map(([key, items]) => { const [store_id, view] = key.split("|"); return { store_id, view, installment_count: items.length, amount_cents: cents(items) }; }) };
  }

  if (name === "billing_summary") {
    const day = today();
    const rows = table("installments").filter(inScope);
    const open = rows.filter((row) => row.status !== "paid" && row.status !== "cancelled");
    const buckets: Record<string, Row[]> = {
      open,
      overdue: open.filter((row) => String(row.due_on) < day),
      week: open.filter((row) => String(row.due_on) >= day && String(row.due_on) <= addDays(day, 7)),
      no_boleto: rows.filter((row) => row.status === "scheduled" && !row.boleto_url),
      paid: rows.filter((row) => row.status === "paid"),
      all: rows,
    };
    return { data: Object.entries(buckets).map(([bucket, items]) => ({ bucket, installment_count: items.length, amount_cents: cents(items) })) };
  }

  if ((["store_payout_page", "store_payout_statement", "store_payout_statement_export"].includes(name) && scope) || (name === "operator_payout_page" && !scope)) {
    const operator = name === "operator_payout_page", exportMode = args.p_export === true;
    const statement = name === "store_payout_statement" || name === "store_payout_statement_export";
    const asOf = String(args.p_at ?? new Date().toISOString());
    const storeId = operator ? args.p_store_id : scope;
    const query = String(args.p_query ?? "").toLocaleLowerCase("pt-BR"), digits = query.replace(/[^0-9]/g, "");
    const statuses = Array.isArray(args.p_statuses) ? args.p_statuses : null;
    const filtered: Row[] = table("store_payouts").flatMap(payout => {
      const dateValue = args.p_basis === "credito" ? payout.completed_at : payout.created_at;
      if (!dateValue || (args.p_basis === "credito" && payout.status !== "completed")) return [];
      const expectedStart = Date.parse(String(payout.approved_at ?? ""));
      const expected = Number.isFinite(expectedStart) ? expectedStart + 86_400_000 : null;
      const credit = Date.parse(String(payout.completed_at ?? ""));
      const late = expected !== null && (payout.status === "completed" ? credit > expected
        : ["pending", "processing", "failed"].includes(String(payout.status)) && Date.parse(asOf) > expected);
      if (storeId && payout.store_id !== storeId || statuses && !statuses.includes(payout.status) || args.p_source && payout.source !== args.p_source
        || args.p_from && brazilDay(dateValue) < String(args.p_from) || args.p_to && brazilDay(dateValue) > String(args.p_to)
        || args.p_late && !late || statement && Date.parse(String(payout.created_at)) > Date.parse(asOf)) return [];
      const sale = table("sales").find(row => row.id === payout.sale_id && row.store_id === payout.store_id);
      const app = table("applications").find(row => row.id === sale?.application_id && row.store_id === payout.store_id);
      const customer = table("customers").find(row => row.id === app?.customer_id && row.store_id === payout.store_id);
      if (query && !String(customer?.full_name ?? "").toLocaleLowerCase("pt-BR").includes(query) && !String(app?.protocol ?? "").toLocaleLowerCase("pt-BR").includes(query)
        && (operator || digits.length < 3 || !String(customer?.cpf ?? "").includes(digits))) return [];
      const installment = table("installments").find(row => row.id === payout.installment_id && row.store_id === payout.store_id);
      const store = table("stores").find(row => row.id === payout.store_id);
      return [{ id: payout.id, store_id: payout.store_id, sale_id: payout.sale_id, source: payout.source, installment_id: payout.installment_id ?? null,
        amount_cents: payout.amount_cents, gross_cents: payout.gross_cents, commission_cents: payout.commission_cents, status: payout.status, created_at: payout.created_at, completed_at: payout.completed_at ?? null,
        application_id: app?.id ?? null, customer_id: app?.customer_id ?? null, customer_name: customer?.full_name ?? null, protocol: app?.protocol ?? null, installment_number: installment?.installment_number ?? null,
        ...(statement ? { expected_at: expected === null ? null : new Date(expected).toISOString(), is_late: late } : {}),
        ...(operator ? { attempts: payout.attempts, last_error_code: payout.last_error_code ?? null, provider_transfer_id: payout.provider_transfer_id ?? null, processing_started_at: payout.processing_started_at ?? null, store_name: store?.name ?? null, payout_method: store?.payout_method ?? null } : {}),
      }];
    });
    const oldest = operator && !exportMode && statuses?.length === 1 && statuses[0] === "pending";
    filtered.sort((a, b) => (oldest ? 1 : -1) * String(a.created_at).localeCompare(String(b.created_at)) || (operator ? 1 : -1) * String(a.id).localeCompare(String(b.id)));
    const projected = (row: Row) => { const result = { ...row }; delete result.customer_id; return result; };
    if (name === "store_payout_statement_export") {
      const signature = (row: Row) => createHash("sha256").update(JSON.stringify(row)).digest("hex");
      if (args.p_manifest) return { data: { at: asOf, count: filtered.length, amount_cents: cents(filtered),
        digest: createHash("sha256").update(filtered.map(row => signature(projected(row))).join("")).digest("hex") } };
      const previous = args.p_before_id ? filtered.findIndex(row => row.id === args.p_before_id && row.created_at === args.p_before_at) : -1;
      const rows = filtered.slice(previous + 1, previous + 1001).map(projected).map(row => ({ row, digest: signature(row) }));
      return { data: { at: asOf, rows } };
    }
    const size = exportMode ? operator ? 20000 : 10000 : operator ? 100 : 50;
    const page = exportMode ? 1 : Math.min(Math.max(1, Number(args.p_page) || 1), Math.max(1, Math.ceil(filtered.length / size)));
    const per = new Map<string, Row>();
    if (!operator) for (const row of filtered) {
      const key = String(row.customer_id ?? ""), item = per.get(key);
      if (item) { item.amount_cents = Number(item.amount_cents) + Number(row.amount_cents); item.payout_count = Number(item.payout_count) + 1; if (String(row.application_id) < String(item.application_id)) item.application_id = row.application_id; }
      else per.set(key, { customer_name: row.customer_name ?? "Cliente", application_id: row.application_id, amount_cents: Number(row.amount_cents), payout_count: 1 });
    }
    const rows = filtered.slice((page - 1) * size, page * size).map(projected);
    return { data: { rows, count: filtered.length, page, amount_cents: cents(filtered), by_customer: [...per.values()].sort((a, b) => Number(b.amount_cents) - Number(a.amount_cents)).slice(0, 10) } };
  }

  if (name === "store_payout_calendar" && scope) {
    const month = String(args.p_month).slice(0, 7);
    const landed = new Map<string, number>();
    const planning = new Map<string, { day: string; kind: string; cents: number; count: number; first_generated: string; last_generated: string; application_id: unknown }>();
    let undated = 0;
    for (const row of mine("store_payouts")) {
      const generated = brazilDay(row.created_at);
      if (row.status === "completed" && row.completed_at) {
        const day = brazilDay(row.completed_at);
        if (day.startsWith(month)) landed.set(day, (landed.get(day) ?? 0) + Number(row.amount_cents));
        continue;
      }
      const awaiting = row.status === "awaiting_approval";
      const open = row.status === "pending" || row.status === "processing";
      if (!awaiting && !open) continue;
      if (open && !row.approved_at) {
        if (generated.startsWith(month)) undated += Number(row.amount_cents);
        continue;
      }
      const day = awaiting ? generated : brazilDay(new Date(Date.parse(String(row.approved_at)) + 86_400_000).toISOString());
      if (!day.startsWith(month)) continue;
      const kind = awaiting ? "awaiting" : "expected";
      const key = day + "/" + kind;
      const group = planning.get(key);
      if (group) {
        group.count++;
        group.cents += Number(row.amount_cents);
        if (generated < group.first_generated) group.first_generated = generated;
        if (generated > group.last_generated) group.last_generated = generated;
        group.application_id = null;
      } else {
        const sale = table("sales").find(sale => sale.id === row.sale_id && sale.store_id === scope);
        planning.set(key, { day, kind, cents: Number(row.amount_cents), count: 1, first_generated: generated,
          last_generated: generated, application_id: sale?.application_id ?? null });
      }
    }
    return { data: { landed: [...landed].map(([day, cents]) => ({ day, cents })), planning: [...planning.values()], undated_cents: undated } };
  }
  if (name === "store_payout_credit_page" && scope) {
    const credits = mine("store_payouts").filter(row => row.status === "completed" && row.completed_at && brazilDay(row.completed_at) === args.p_day);
    credits.sort((left, right) => String(left.completed_at).localeCompare(String(right.completed_at)) || String(left.id).localeCompare(String(right.id)));
    const pageSize = 10;
    const page = Math.min(Number(args.p_page) || 1, Math.max(1, Math.ceil(credits.length / pageSize)));
    const rows = credits.slice((page - 1) * pageSize, page * pageSize).map(row => {
      const sale = table("sales").find(sale => sale.id === row.sale_id && sale.store_id === scope);
      return { id: row.id, amount_cents: Number(row.amount_cents), completed_at: row.completed_at, application_id: sale?.application_id ?? null };
    });
    return { data: { count: credits.length, cents: cents(credits), page, rows } };
  }
  if (name === "payout_summary") {
    const rows = table("store_payouts").filter(inScope);
    return { data: ["pending", "processing", "completed", "failed"].map((status) => {
      const items = rows.filter((row) => row.status === status);
      return { status, payout_count: items.length, amount_cents: cents(items) };
    }) };
  }

  if (name === "operator_dashboard" && !scope) {
    const day = today();
    const since = typeof args.p_since === "string" ? args.p_since : addDays(day, -30);
    const after = (value: unknown) => typeof value === "string" && value.slice(0, 10) >= since;
    const payouts = table("store_payouts");
    return { data: table("stores").map((store) => {
      const mine = (name: string) => table(name).filter((row) => row.store_id === store.id);
      const apps = mine("applications").filter((row) => row.status !== "draft" && after(row.submitted_at ?? row.created_at));
      const decisions = table("application_decisions");
      const reviews = apps.flatMap((app) => {
        const first = decisions.filter((d) => d.application_id === app.id).map((d) => String(d.created_at)).sort()[0];
        return first && app.submitted_at ? [(Date.parse(first) - Date.parse(String(app.submitted_at))) / 60_000] : [];
      });
      const sales = mine("sales").filter((row) => after(row.created_at ?? row.entry_paid_at ?? day));
      const installments = mine("installments");
      const paid = installments.filter((row) => row.status === "paid" && after(row.paid_at ?? row.due_on));
      const open = installments.filter((row) => row.status !== "paid" && row.status !== "cancelled");
      const myPayouts = payouts.filter((row) => row.store_id === store.id);
      const shareOf = (installmentId: unknown) => Number(myPayouts.find((p) => p.installment_id === installmentId)?.amount_cents ?? 0);
      const entries = mine("sales").filter((row) => row.entry_status === "paid" && after(row.entry_paid_at));
      return {
        store_id: store.id, store_name: store.name, store_active: store.active,
        applications: apps.length,
        approved: apps.filter((row) => row.status === "approved" || row.status === "sale_completed").length,
        rejected: apps.filter((row) => row.status === "rejected").length,
        cancelled: apps.filter((row) => row.status === "cancelled").length,
        avg_review_minutes: reviews.length ? Math.round(reviews.reduce((a, b) => a + b, 0) / reviews.length * 10) / 10 : null,
        sales: sales.length,
        sold_cents: sales.reduce((sum, row) => sum + Number(row.sale_amount_cents), 0),
        received_cents: cents(paid) + entries.reduce((sum, row) => sum + Number(row.entry_cents), 0),
        credmais_share_cents: paid.reduce((sum, row) => sum + Number(row.amount_cents) - shareOf(row.id), 0) - cents(myPayouts.filter((row) => row.source === "advance" && row.status === "completed" && after(row.completed_at))),
        open_cents: cents(open),
        overdue_cents: cents(open.filter((row) => String(row.due_on) < day)),
        payout_pending_cents: cents(myPayouts.filter((row) => ["pending", "processing", "failed"].includes(String(row.status)))),
        payout_completed_cents: cents(myPayouts.filter((row) => row.status === "completed" && after(row.completed_at))),
      };
    }) };
  }

  // Fictitious monthly series for the dashboards and charts: 12 months ending in the current one, integer cents.
  if (!scope && (name === "operator_monthly_series" || name === "operator_sales_monthly_totals")) {
    const scale = typeof args.p_store_id === "string" ? 0.3 : 1;
    const months = monthKeys(Math.min(Math.max(Number(args.p_months) || 12, 1), 36));
    return { data: months.map((month, i) => {
      const f = curve(i, months.length), applications = Math.round(120 * f * scale), approved = Math.round(applications * 0.66), sales = Math.round(applications * 0.5);
      const totals = { month: `${month}-01`, sold_cents: cents100(sales * 118_000) };
      if (name === "operator_sales_monthly_totals") return totals;
      return { ...totals, applications, approved, rejected: Math.round(applications * 0.22), sales, overdue_cents: cents100(1_150_000 * f * scale) };
    }) };
  }

  if (name === "financial_report" && !scope) {
    const from = String(args.p_from ?? "").slice(0, 7), to = String(args.p_to ?? today()).slice(0, 7);
    const months = monthKeys(24).filter((month) => month >= from && month <= to);
    return { data: months.map((month, i) => {
      const f = curve(i + 24 - months.length, 24), installments = cents100(9_200_000 * f), entries = cents100(2_100_000 * f), lateCharges = cents100(installments * 0.025);
      const payouts = cents100((installments + entries) * 0.62), fees = cents100(1_400_000 + 20_000 * i);
      return { month: `${month}-01`, installments_received_cents: installments, late_charges_cents: lateCharges, entries_received_cents: entries, payouts_generated_cents: payouts,
        commission_cents: cents100((installments + entries) * 0.05), fees_received_cents: fees, credmais_revenue_cents: installments + lateCharges + entries - payouts + fees };
    }) };
  }

  // Open installments by days late, straight from the fictitious installments.
  if (name === "receivables_aging" && !scope) {
    return { data: table("stores").map((store) => {
      const open = table("installments").filter((row) => row.store_id === store.id && isOpen(row));
      const band = (min: number, max: number) => cents(open.filter((row) => lateDays(row) >= min && lateDays(row) <= max));
      return { store_id: store.id, store_name: store.name, current_cents: cents(open.filter((row) => lateDays(row) <= 0)), d1_30_cents: band(1, 30), d31_60_cents: band(31, 60), d61_90_cents: band(61, 90), d90_plus_cents: band(91, 1_000_000), overdue_count: open.filter((row) => lateDays(row) > 0).length };
    }).filter((row) => row.current_cents + row.d1_30_cents + row.d31_60_cents + row.d61_90_cents + row.d90_plus_cents > 0) };
  }
  if (name === "overdue_buckets" && !scope) {
    const mins = (args.p_mins as number[] | undefined) ?? [], maxs = (args.p_maxs as number[] | undefined) ?? [];
    const open = table("installments").filter((row) => isOpen(row) && lateDays(row) > 0);
    return { data: mins.map((min, i) => { const items = open.filter((row) => lateDays(row) >= min && lateDays(row) <= maxs[i]); return { bucket: i + 1, item_count: items.length, amount_cents: cents(items) }; }) };
  }
  if (name === "operator_portfolio_report" && !scope) {
    const stores = table("stores").filter(store => (!args.p_store_id || store.id === args.p_store_id) && (!args.p_segment || store.segment === args.p_segment));
    const ids = new Set(stores.map(store => store.id));
    const open = table("installments").filter(row => ids.has(row.store_id) && isOpen(row) && !row.agreement_id && !row.written_off_at);
    const rates = [300, 1000, 3000, 5000, 10000];
    const starts = [1, 31, 61, 91, 181];
    const band = (items: Row[], min: number, max: number) => items.filter(row => lateDays(row) >= min && lateDays(row) <= max);
    const policy = { version: 1, rates_bps: rates, changed_at: "2026-11-01T12:00:00Z" };
    const aging = stores.map(store => {
      const items = open.filter(row => row.store_id === store.id);
      return { store_id: store.id, store_name: store.name, current_cents: cents(band(items, -Infinity, 0)), d1_30_cents: cents(band(items, 1, 30)),
        d31_60_cents: cents(band(items, 31, 60)), d61_90_cents: cents(band(items, 61, 90)), d90_plus_cents: cents(band(items, 91, Infinity)),
        overdue_count: band(items, 1, Infinity).length };
    });
    const buckets = rates.map((rate, index) => {
      const items = band(open, starts[index], starts[index + 1] ? starts[index + 1] - 1 : Infinity);
      return { bucket: index + 1, item_count: items.length, amount_cents: cents(items), rate_bps: rate, provision_cents: Math.round(cents(items) * rate / 10000) };
    });
    return { data: { as_of: today(), policy, history: [policy], aging, buckets } };
  }
  if (name === "sales_cohort_report" && !scope) {
    const from = String(args.p_from ?? "").slice(0, 7);
    const months = [...new Set(table("sales").map((sale) => brazilDay(sale.created_at).slice(0, 7)))].filter((month) => month >= from).sort();
    return { data: months.map((month) => {
      const sales = table("sales").filter((sale) => brazilDay(sale.created_at).slice(0, 7) === month), live = sales.filter((sale) => sale.status !== "cancelled");
      const items = table("installments").filter((row) => live.some((sale) => sale.id === row.sale_id) && row.status !== "cancelled");
      const late = items.filter((row) => isOpen(row) && lateDays(row) > 0);
      return { month, sales: live.length, sold_cents: sum(live.map((sale) => Number(sale.sale_amount_cents))), cancelled: sales.length - live.length, financed_cents: cents(items),
        paid_cents: cents(items.filter((row) => row.status === "paid")), late_cents: cents(late), late30_cents: cents(late.filter((row) => lateDays(row) > 30)) };
    }) };
  }
  if (name === "operator_portfolio_roll_rate" && !scope) {
    const [year, month] = today().split("-").map(Number);
    return { data: { months: Array.from({ length: 11 }, (_, offset) => ({
      previous_month: new Date(Date.UTC(year, month - 2 - offset, 1)).toISOString().slice(0, 10),
      next_month: new Date(Date.UTC(year, month - 1 - offset, 1)).toISOString().slice(0, 10), unit_count: 0, transitions: [],
    })) } };
  }

  if (name === "store_home_summary" && scope && args.p_store_id === scope) {
    const day = today(), since90 = daysAgoIso(90);
    const sold = liveSales().filter((row) => brazilDay(row.created_at) === day), payouts = mine("store_payouts").filter((row) => row.status !== "cancelled" && brazilDay(row.created_at) === day);
    const decisions = mine("application_decisions").filter((row) => String(row.created_at) >= since90 && row.action !== "needs_information");
    const waits = mine("applications").flatMap((app) => {
      const first = mine("application_decisions").filter((row) => row.application_id === app.id).map((row) => String(row.created_at)).sort()[0];
      return first && app.submitted_at && String(app.created_at) >= since90 && first >= String(app.submitted_at) ? [(Date.parse(first) - Date.parse(String(app.submitted_at))) / 60_000] : [];
    });
    const series = (base: number) => monthKeys(6).map((month, i) => ({ month, cents: cents100(base * curve(i + 6, 12)) }));
    return { data: {
      sold_by_month: series(4_300_000), paid_by_month: series(2_700_000),
      today_sales: { count: sold.length, cents: sum(sold.map((row) => Number(row.sale_amount_cents))) },
      today_payouts: { count: payouts.length, cents: cents(payouts) },
      late_sales: new Set(mine("installments").filter((row) => isOpen(row) && String(row.due_on) < day).map((row) => row.sale_id)).size,
      decisions_final: decisions.length, decisions_approved: decisions.filter((row) => row.action === "approved").length,
      avg_wait_minutes: waits.length ? Math.round(sum(waits) / waits.length) : null,
      waiting_now: mine("applications").filter((row) => row.customer_waiting && ["submitted", "in_review"].includes(String(row.status))).length,
    } };
  }

  // The fictitious dataset has no reconciliation exceptions nor per-operator timings.
  if ((name === "operator_reconciliation_summary" || name === "operator_review_times") && !scope) return { data: [] };
  if (name === "operator_reconciliation_page" && !scope) return { data: { count: 0, page: 1, page_size: 100, items: [] } };

  // No quotation, interest or aftersale source records are present in this preview dataset.
  if (name === "store_agenda_page" && scope) return { data: { count: 0, today: today(), items: [] } };

  if (name === "operator_insights" && !scope) {
    const days = Math.min(365, Math.max(7, Number(args.p_days) || 30)), since = daysAgoIso(days);
    const applications = table("applications").filter(row => row.submitted_at && String(row.submitted_at) >= since);
    const forms = table("pre_applications").filter(row => String(row.created_at) >= since);
    const sales = table("sales").filter(row => row.status !== "cancelled" && String(row.created_at) >= since);
    const stores = table("stores").filter(row => row.active && !String(row.slug).startsWith("loja-teste-qa-"));
    const approved = (rows: Row[]) => rows.filter(row => row.status === "approved" || row.status === "sale_completed").length;
    const countBy = (key: (row: Row) => number) => applications.reduce<Record<string, number>>((result, row) => ({ ...result, [key(row)]: (result[key(row)] ?? 0) + 1 }), {});
    const byStore = stores.map(store => {
      const sent = applications.filter(row => row.store_id === store.id);
      return { store_id: store.id, store: store.name, submitted: sent.length, approved: approved(sent), rejected: sent.filter(row => row.status === "rejected").length, forms: forms.filter(row => row.store_id === store.id).length };
    }).sort((a, b) => b.submitted - a.submitted);
    const cities = new Map<string, { city: string; sales: number; cents: number }>();
    const segments = new Map<string, { segment: string; sales: number; cents: number }>();
    for (const sale of sales) {
      const customer = table("customers").find(row => row.id === appOf(sale)?.customer_id);
      const store = stores.find(row => row.id === sale.store_id);
      const city = `${customer?.city || "sem cidade"}${customer?.state ? `/${customer.state}` : ""}`, segment = String(store?.segment ?? "outros");
      const cityRow = cities.get(city) ?? { city, sales: 0, cents: 0 }, segmentRow = segments.get(segment) ?? { segment, sales: 0, cents: 0 };
      cities.set(city, { city, sales: cityRow.sales + 1, cents: cityRow.cents + Number(sale.sale_amount_cents) });
      segments.set(segment, { segment, sales: segmentRow.sales + 1, cents: segmentRow.cents + Number(sale.sale_amount_cents) });
    }
    const agreements = table("agreements").filter(row => String(row.created_at) >= since);
    const firstUnpaid = table("installments").filter(row => row.installment_number === 1 && isOpen(row) && String(row.due_on) < today() && !row.agreement_id).flatMap(row => {
      const sale = table("sales").find(sale => sale.id === row.sale_id && sale.status === "active");
      if (!sale) return [];
      return [{ application_id: sale.application_id, name: table("customers").find(customer => customer.id === appOf(sale)?.customer_id)?.full_name, store: table("stores").find(store => store.id === sale.store_id)?.name, due_on: row.due_on, cents: row.amount_cents }];
    }).sort((a, b) => String(a.due_on).localeCompare(String(b.due_on))).slice(0, 50);
    return { data: {
      days, funnel: { forms: forms.length, submitted: applications.length, approved: approved(applications), sales: sales.length, paid_off: sales.filter(sale => !table("installments").some(row => row.sale_id === sale.id && isOpen(row))).length },
      by_store: byStore, by_hour: countBy(row => brazilHour(row.submitted_at)), by_weekday: countBy(row => new Date(`${brazilDay(row.submitted_at)}T12:00:00Z`).getUTCDay()),
      by_city: [...cities.values()].sort((a, b) => b.cents - a.cents).slice(0, 15), by_segment: [...segments.values()].map(row => ({ segment: row.segment, sales: row.sales, avg_cents: Math.round(row.cents / row.sales) })),
      agreements: { count: agreements.length, total_cents: sum(agreements.map(row => Number(row.total_cents))), discount_cents: sum(agreements.map(row => Number(row.discount_cents))) },
      cancellations: { sales: table("sales").filter(row => row.status === "cancelled" && String(row.created_at) >= since).length, requests: table("sale_cancellation_requests").filter(row => String(row.created_at) >= since).length, returns: table("sale_cancellation_requests").filter(row => String(row.created_at) >= since && row.kind === "devolucao").length },
      inactive_stores: stores.filter(store => !table("applications").some(row => row.store_id === store.id && String(row.submitted_at) > daysAgoIso(30))).map(store => ({ id: store.id, name: store.name, last: table("applications").filter(row => row.store_id === store.id && row.submitted_at).map(row => String(row.submitted_at)).sort().at(-1) ?? null })),
      refusal_alerts: byStore.filter(row => row.approved + row.rejected >= 5 && row.rejected / (row.approved + row.rejected) > .5).map(row => ({ id: row.store_id, name: row.store, rejected: row.rejected, decided: row.approved + row.rejected })),
      contacts_to_fix: table("customers").filter(row => String(row.phone ?? "").replace(/\D/g, "").length < 10 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(row.email ?? ""))).length,
      first_unpaid: firstUnpaid,
    } };
  }

  if (name === "store_aftersales_page" && scope) {
    const day = today();
    const visible = mine("sales").flatMap(sale => {
      const app = mine("applications").find(row => row.id === sale.application_id);
      const customer = app && mine("customers").find(row => row.id === app.customer_id);
      if (!app || !customer) return [];
      const event = mine("store_aftersale_events").filter(row => row.sale_id === sale.id).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)) || String(b.id).localeCompare(String(a.id)))[0];
      const scheduledOn = typeof event?.scheduled_on === "string" ? event.scheduled_on : null;
      const deadline = ["picked_up", "delivered", "resolved"].includes(String(event?.kind)) ? "closed"
        : !scheduledOn ? "none" : scheduledOn < day ? "late" : scheduledOn === day ? "today" : "upcoming";
      return [{ id: sale.id, application_id: sale.application_id, status: sale.status, created_at: sale.created_at, sale_amount_cents: String(sale.sale_amount_cents), protocol: app.protocol, description: app.sale_description, customer_id: customer.id, customer_name: customer.full_name, aftersale_kind: event?.kind ?? null, scheduled_on: scheduledOn, deadline_state: deadline }];
    });
    const query = String(args.p_query ?? "").toLocaleLowerCase("pt-BR");
    const rows = visible.filter(row => (!query || [row.description, row.protocol, row.customer_name].some(value => String(value ?? "").toLocaleLowerCase("pt-BR").includes(query)))
      && (!args.p_aftersale || (row.aftersale_kind ?? "no_event") === args.p_aftersale) && (!args.p_deadline || row.deadline_state === args.p_deadline)
      && (!args.p_stage || row.status === args.p_stage) && (!args.p_from || brazilDay(row.created_at) >= String(args.p_from)) && (!args.p_until || brazilDay(row.created_at) <= String(args.p_until)))
      .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)) || String(b.id).localeCompare(String(a.id)));
    const page = Math.max(1, Math.min(1000000, Number(args.p_page) || 1)), size = Math.max(1, Math.min(5001, Number(args.p_page_size) || 20));
    return { data: { total: rows.length, items: rows.slice((page - 1) * size, page * size), focused: visible.find(row => row.id === args.p_id) ?? null } };
  }

  // Read-only demo pages for quotations and interests; the forms stay disabled in preview.
  if ((name === "store_quotations_page" || name === "store_interests_page") && scope) {
    const quotations = name === "store_quotations_page";
    const items = (quotations
      ? [{ id: "demo-orcamento-1", description: "Geladeira frost free (exemplo)", stage: "sent", amount_cents: 259900, entry_cents: 20000, installment_count: 10, payment_frequency: "monthly", valid_until: addDays(today(), -2), customer_name: "Larissa Campos Freire", cancelled_interest: false, created_at: daysAgoIso(5) },
        { id: "demo-orcamento-2", description: "Sofá retrátil (exemplo)", stage: "sent", amount_cents: 189900, entry_cents: 0, installment_count: 8, payment_frequency: "monthly", valid_until: today(), customer_name: "Ricardo Nogueira Sales", cancelled_interest: false, created_at: daysAgoIso(3) }]
      : [{ id: "demo-interesse-1", description: "Fogão 5 bocas (exemplo)", stage: "new", amount_cents: 89900, entry_cents: 0, installment_count: 6, payment_frequency: "monthly", contact_name: "Vanessa Prado Leite", contact_phone: "(11) 98000-1001", contact_shared_at: daysAgoIso(1), customer_id: null, created_at: daysAgoIso(1) }])
      .filter((row) => !args.p_id || row.id === args.p_id);
    return { data: { total: items.length, items } };
  }

  if (name === "store_commercial_alerts" && scope) {
    return { data: { expired_quotes: 1, expiring_quotes: 2, overdue_contacts: 1, today_contacts: 1, new_leads: 2, total: 4, items: [
      { kind: "quotation", id: "demo-orcamento-1", label: "Orçamento de geladeira (exemplo)", href: "/loja/orcamentos", due_date: addDays(today(), -2) },
      { kind: "quotation", id: "demo-orcamento-2", label: "Orçamento de sofá (exemplo)", href: "/loja/orcamentos", due_date: today() },
      { kind: "interest", id: "demo-interesse-1", label: "Interesse em fogão (exemplo)", href: "/loja/orcamentos", due_date: addDays(today(), -1) },
      { kind: "interest", id: "demo-interesse-2", label: "Interesse em notebook (exemplo)", href: "/loja/orcamentos", due_date: today() },
    ] } };
  }

  // Store screens that share the operator's sample answers, limited to the active store.
  if (scope !== null && (name === "store_pix_change_status" || name === "commercial_funnel")) {
    return { data: operatorData(name, name === "commercial_funnel" ? { ...args, p_store: scope } : args) };
  }
  if (scope === null && name === "operator_settings_history") return { data: { count: 0, items: [] } };

  // Operator-only screens: figures over the same fictitious rows. Never provider (Asaas) results.
  if (scope === null) {
    const data = name.startsWith("field_") ? fieldData(name, args) : operatorData(name, args);
    if (data !== undefined) return { data };
  }

  return null;
}

const OPERATOR_NAME = "Operador CredCompras";
const realStores = () => table("stores").filter((row) => row.active && !String(row.slug).startsWith("loja-teste-qa-"));
const storeNameOf = (id: unknown) => String(table("stores").find((row) => row.id === id)?.name ?? "Loja");
const applicationOf = (id: unknown) => table("applications").find((row) => row.id === id);
const customerOf = (id: unknown) => table("customers").find((row) => row.id === id);
const monthOf = (iso: unknown) => brazilDay(iso).slice(0, 7);
const lower = (value: unknown) => String(value ?? "").trim().toLocaleLowerCase("pt-BR");
const digitsOf = (value: unknown) => String(value ?? "").replace(/\D/g, "");
/** Open installments of active sales that are not inside an agreement (what is still to be collected). */
const openInstallments = () => table("installments").filter((row) => isOpen(row) && !row.agreement_id && table("sales").some((sale) => sale.id === row.sale_id && sale.status === "active"));
const pageOf = (rows: Row[], page: unknown, size: number) => { const number = Math.max(1, Number(page) || 1); return rows.slice((number - 1) * size, number * size); };

/** Fictitious monthly closing: the same curve as `financial_report`, so both screens tell one story. */
const closingFor = (month: string) => {
  const key = month.slice(0, 7), index = monthKeys(24).indexOf(key), f = index < 0 ? 0.3 : curve(index, 24);
  const installments = cents100(9_200_000 * f), entries = cents100(2_100_000 * f), payouts = cents100((installments + entries) * 0.62);
  const sales = Math.round(60 * f), overdue = cents100(1_150_000 * f);
  return {
    month: `${key}-01`, installments_cents: installments, installments_count: Math.round(installments / 18_000), late_charges_cents: cents100(installments * 0.025), entries_cents: entries,
    agreements_cents: cents100(300_000 * f), payouts_generated_cents: payouts, commission_cents: cents100((installments + entries) * 0.05), payouts_completed_cents: cents100(payouts * 0.9),
    fees_cents: cents100(1_400_000 + 20_000 * Math.max(index, 0)), sales_count: sales, sales_cents: sales * 118_000, financed_cents: cents100(sales * 118_000 * 1.12), overdue_cents: overdue, open_cents: overdue * 8,
  };
};

const FIELD_SELLER_ID = "00000000-0000-4000-8009-000000000008";
const FIELD_ME = { id: PREVIEW_FIELD_ID, name: "Beatriz Moreira Campos", kind: "coordinator" as const };

/** Street-team panel (`/rua`): fictitious coordinator with one seller, over the same fictitious customers and stores. */
function fieldData(name: string, args: Record<string, unknown>): unknown {
  const day = today();
  const stores = realStores();
  const customers = table("customers");
  const sellerName = "Diego Ferreira Lopes";
  const ago = (days: number) => daysAgoIso(days);
  const contact = (id: number, kind: string, result: string, days: number) => ({ id: `00000000-0000-4000-8009-00000000c${String(id).padStart(3, "0")}`, kind, result, created_at: ago(days) });
  const opportunity = (index: number, owner: "me" | "seller", stage: string, store: number, interest: string, returnOffset: number | null, contacts: ReturnType<typeof contact>[], extra: Row = {}) => ({
    id: `00000000-0000-4000-8009-00000000b${String(index).padStart(3, "0")}`, owner_id: owner === "me" ? PREVIEW_FIELD_ID : FIELD_SELLER_ID, owner_name: owner === "me" ? FIELD_ME.name : sellerName,
    full_name: String(customers[index % customers.length].full_name), phone: `(11) 9${String(8100 + index * 137).padStart(4, "0")}-${String(2000 + index * 411).slice(0, 4)}`,
    store_slug: String(stores[store % stores.length].slug), interest, stage, return_on: returnOffset === null ? null : addDays(day, returnOffset), notes: "",
    pre_application_id: null, application_id: null, sale_status: null, contacts, ...extra,
  });
  const all = [
    opportunity(0, "me", "new", 0, "Geladeira frost free", -1, [contact(1, "call", "Pediu retorno no fim da tarde.", 3)], { notes: "Prefere ser chamada depois das 17h." }),
    opportunity(1, "me", "contacted", 1, "Óculos de grau", 0, [contact(2, "visit", "Conheceu a loja e gostou das condições.", 5), contact(3, "call", "Vai conferir a renda e responder.", 1)]),
    opportunity(2, "seller", "interested", 0, "Sofá retrátil", 3, [contact(4, "visit", "Pediu orçamento de dois modelos.", 2)]),
    opportunity(3, "seller", "new", 1, "Notebook", null, []),
    opportunity(4, "me", "closed", 0, "Fogão 5 bocas", null, [contact(5, "visit", "Ficha enviada à loja.", 12)], { pre_application_id: "00000000-0000-4000-8009-00000000d001", application_id: "00000000-0000-4000-8009-00000000d002", sale_status: "active" }),
    opportunity(5, "me", "lost", 1, "Guarda-roupa", null, [contact(6, "call", "Sem interesse no momento.", 20)]),
  ];
  const open = (item: { stage: string }) => item.stage !== "closed" && item.stage !== "lost";
  const alertsOf = (items: typeof all) => ({ overdue: items.filter((item) => open(item) && item.return_on && item.return_on < day).length, today: items.filter((item) => open(item) && item.return_on === day).length, uncontacted: items.filter((item) => open(item) && item.contacts.length === 0).length });
  const month = String(args.p_month ?? `${day.slice(0, 7)}-01`).slice(0, 7);
  const factor = month === day.slice(0, 7) ? 1 : 0.8;

  switch (name) {
    case "field_store_list": return stores.map((row) => ({ slug: row.slug, name: row.name, city: row.city, state: row.state, segment: row.segment }));
    case "field_commercial_page": {
      const query = lower(args.p_query), stage = String(args.p_stage ?? ""), owner = String(args.p_owner ?? ""), notice = String(args.p_notice ?? ""), until = args.p_until ? String(args.p_until) : "";
      const rows = all.filter((item) => (!args.p_agenda || (open(item) && item.return_on)) && (!query || lower(item.full_name).includes(query) || lower(item.interest).includes(query)) && (!stage || item.stage === stage) && (!owner || item.owner_id === owner)
        && (!notice || (notice === "overdue" ? open(item) && item.return_on !== null && item.return_on < day : notice === "today" ? open(item) && item.return_on === day : open(item) && item.contacts.length === 0)) && (!until || (item.return_on !== null && item.return_on <= until)));
      const focused = all.find((item) => item.id === args.p_focus) ?? null;
      const history = focused ? focused.contacts : [];
      return { me: { id: PREVIEW_FIELD_ID, kind: FIELD_ME.kind }, today: day, members: [{ id: FIELD_SELLER_ID, name: sellerName }], opportunities: pageOf(rows, args.p_page, 25), goals: [], count: rows.length, focused, history_count: history.length, history: pageOf(history as Row[], args.p_history_page, 10), alerts: alertsOf(all) };
    }
    case "field_goal_results": {
      const item = (id: string, who: string, base: number[], sales: number, overdue: number) => ({
        seller_id: id, name: who, visits: 20, opportunities: 8, conversions: 3, actual_visits: Math.round(base[0] * factor), actual_opportunities: Math.round(base[1] * factor), actual_conversions: Math.round(base[2] * factor),
        overdue, uncontacted_14d: id === PREVIEW_FIELD_ID ? 1 : 0, proposals: Math.round(base[3] * factor), sales: Math.round(sales * factor), sales_cents: Math.round(sales * factor) * 118_000,
      });
      return { month, me: { id: PREVIEW_FIELD_ID, kind: FIELD_ME.kind }, members: [{ id: FIELD_SELLER_ID, name: sellerName }], items: [item(PREVIEW_FIELD_ID, FIELD_ME.name, [16, 6, 2, 4], 2, 1), item(FIELD_SELLER_ID, sellerName, [12, 5, 1, 2], 1, 0)] };
    }
    case "field_commission_statement": {
      const sales = table("sales");
      const line = (index: number, agent: "me" | "seller", kind: string, base: number, rate: number, status: string, days: number) => ({
        id: `00000000-0000-4000-8009-00000000e${String(index).padStart(3, "0")}`, sale_id: String(sales[index % Math.max(sales.length, 1)]?.id ?? `00000000-0000-4000-8009-00000000f${String(index).padStart(3, "0")}`),
        agent_id: agent === "me" ? PREVIEW_FIELD_ID : FIELD_SELLER_ID, agent_name: agent === "me" ? FIELD_ME.name : sellerName, kind, base_cents: base, rate_bps: rate, amount_cents: Math.round(base * rate / 10_000),
        status, created_at: ago(days), paid_at: status === "paid" ? ago(days - 2) : null,
      });
      const lines = [line(0, "me", "sale", 118_000, 300, "pending", 2), line(1, "me", "override", 236_000, 100, "pending", 4), line(2, "seller", "sale", 150_000, 250, "pending", 6), line(3, "me", "sale", 98_000, 300, "paid", 20), line(4, "seller", "sale", 120_000, 250, "cancelled", 24)];
      const status = String(args.p_status ?? ""), agent = args.p_agent ? String(args.p_agent) : "";
      const rows = lines.filter((row) => (!status || row.status === status) && (!agent || row.agent_id === agent));
      const total = (key: string) => sum(rows.filter((row) => row.status === key).map((row) => row.amount_cents));
      return { count: rows.length, pending_cents: total("pending"), paid_cents: total("paid"), cancelled_cents: total("cancelled"), items: pageOf(rows, args.p_page, 25), agents: [{ id: PREVIEW_FIELD_ID, name: FIELD_ME.name }, { id: FIELD_SELLER_ID, name: sellerName }] };
    }
    case "field_panel": {
      const sale = Number(table("sales")[0]?.sale_amount_cents ?? 118_000);
      return {
        me: { name: FIELD_ME.name, kind: FIELD_ME.kind, rate_bps: 300, override_bps: 100, seller_rate_bps: 250 },
        team: [{ id: FIELD_SELLER_ID, name: sellerName, phone: "(11) 98888-7766", active: true, rate_bps: 250, forms_month: 5, sales_month: 1, sales_month_cents: sale }],
        forms: [
          { id: "00000000-0000-4000-8009-00000000a001", created_at: ago(1), name: String(customers[0].full_name), store: String(stores[0].name), agent: sellerName, amount_cents: null, pre_status: "new", application_status: null, sale_cents: null, sale_status: null },
          { id: "00000000-0000-4000-8009-00000000a002", created_at: ago(5), name: String(customers[2].full_name), store: String(stores[1 % stores.length].name), agent: FIELD_ME.name, amount_cents: 180_000, pre_status: "converted", application_status: "approved", sale_cents: null, sale_status: null },
          { id: "00000000-0000-4000-8009-00000000a003", created_at: ago(12), name: String(customers[4].full_name), store: String(stores[0].name), agent: FIELD_ME.name, amount_cents: sale, pre_status: "converted", application_status: "approved", sale_cents: sale, sale_status: "active" },
        ],
        late: [{ customer: String(customers[1].full_name), phone: "(11) 97777-1234", store: String(stores[0].name), agent: sellerName, days: 9, count: 1, amount_cents: 18_500 }],
        commission: { pending_cents: 3_540 + 2_360 + 3_750, month_cents: 3_540 + 2_360 + 3_750 + 2_940, paid_cents: 2_940 },
      };
    }
    // Same sample forms as the panel; the real RPC pages them.
    case "field_forms_page": return (fieldData("field_panel", args) as { forms: unknown[] }).forms;
    default: return undefined;
  }
}

/** Monthly commitment factor of a payment frequency, to compare installments with a monthly income. */
const monthlyFactor = (frequency: unknown) => frequency === "weekly" ? 52 / 12 : frequency === "fortnightly" ? 26 / 12 : 1;

function operatorData(name: string, args: Record<string, unknown>): unknown {
  const day = today();
  switch (name) {
    case "operator_inbox_messages": {
      const last = new Map<unknown, Row>();
      for (const message of [...table("application_messages")].sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))) last.set(message.application_id, message);
      return [...last.values()].filter((message) => message.author_side === "store").map((message) => {
        const app = applicationOf(message.application_id);
        return { application_id: message.application_id, protocol: app?.protocol, store_name: storeNameOf(app?.store_id), body: message.body, created_at: message.created_at };
      }).sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
    }
    case "operator_reconciliation": return [];
    case "list_contract_identity_reviews": return [];
    case "operator_task_queue": case "operator_task_queue_case": {
      const status = String(args.p_status ?? "open"), scopeName = String(args.p_scope ?? "responsible"), priority = String(args.p_priority ?? ""), query = lower(args.p_query), nowIso = new Date().toISOString();
      const caseId = name === "operator_task_queue_case" ? args.p_protocol_id : null;
      const rank: Record<string, number> = { high: 0, normal: 1, low: 2 };
      const tasks = table("operator_tasks").filter((row) => {
        const mine = (row.assignee_id ?? row.created_by) === PREVIEW_OPERATOR_ID, created = row.created_by === PREVIEW_OPERATOR_ID, done = Boolean(row.done_at), due = String(row.due_at);
        return (scopeName === "created" ? created : scopeName === "participating" ? mine || created : mine)
          && (caseId === null || row.customer_request_id === caseId || row.aftersale_event_id === caseId)
          && (status === "done" ? done : !done && (status !== "overdue" || due < nowIso) && (status !== "today" || brazilDay(due) === day) && (status !== "upcoming" || brazilDay(due) > day))
          && (!priority || (row.priority ?? "normal") === priority) && (!query || lower(row.title).includes(query));
      }).sort((a, b) => rank[String(a.priority ?? "normal")] - rank[String(b.priority ?? "normal")] || String(a.due_at).localeCompare(String(b.due_at)));
      return { count: tasks.length, operators: [{ id: PREVIEW_OPERATOR_ID, name: OPERATOR_NAME }], items: pageOf(tasks, args.p_page, 25).map((row) => ({
        id: row.id, title: row.title, due_at: row.due_at, priority: row.priority ?? "normal", assignee_id: row.assignee_id ?? null, created_by: row.created_by, updated_at: row.updated_at ?? row.due_at,
        done_at: row.done_at ?? null, overdue: !row.done_at && String(row.due_at) < nowIso, application_id: row.application_id ?? null, responsible_name: OPERATOR_NAME, creator_name: OPERATOR_NAME,
        customer_request_id: row.customer_request_id ?? null, aftersale_event_id: row.aftersale_event_id ?? null,
      })) };
    }
    case "payout_status_summary": {
      const payouts = table("store_payouts");
      return [...new Set(payouts.map((row) => String(row.status)))].map((status) => { const items = payouts.filter((row) => row.status === status); return { status, item_count: items.length, amount_cents: cents(items) }; });
    }
    case "pending_advance_approvals":
    case "pending_ledger_approvals":
    case "pending_financial_setting_approvals":
    case "pending_store_pix_changes":
    case "platform_tariff_schedule":
      return [];
    case "store_pix_change_status":
      return { parent_required: false, has_account: true, id: null, status: null, key_type: null, requested_mask: null, hold_until: null };
    case "operator_advance_queue": {
      const size = Math.min(Math.max(Number(args.p_size) || 6, 1), 50);
      const waiting = table("store_payouts").filter((row) => row.source === "advance" && row.status === "awaiting_approval")
        .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)) || String(a.id).localeCompare(String(b.id)));
      const page = Math.min(Math.max(1, Math.floor(Number(args.p_page) || 1)), Math.max(1, Math.ceil(waiting.length / size)));
      const total = (key: string) => waiting.reduce((sum, row) => sum + Number(row[key] ?? 0), 0);
      return { page, count: waiting.length, amount_cents: total("amount_cents"), gross_cents: total("gross_cents"), commission_cents: total("commission_cents"), oldest_at: waiting[0]?.created_at ?? null,
        rows: waiting.slice((page - 1) * size, page * size).map((row) => { const store = table("stores").find((item) => item.id === row.store_id); return { id: row.id, store_id: row.store_id, sale_id: row.sale_id, amount_cents: row.amount_cents, gross_cents: row.gross_cents,
          commission_cents: row.commission_cents, created_at: row.created_at, store_name: store?.name ?? null, payout_method: store?.payout_method ?? null, application_id: table("sales").find((sale) => sale.id === row.sale_id)?.application_id ?? null }; }) };
    }
    case "payout_monthly": {
      const done = table("store_payouts").filter((row) => row.status === "completed" && row.completed_at);
      return monthKeys(Math.min(Math.max(Number(args.p_months) || 12, 1), 36)).map((month) => { const items = done.filter((row) => monthOf(row.completed_at) === month); return { month: `${month}-01`, completed_cents: cents(items), payouts: items.length }; });
    }
    case "bureau_period_summary": {
      const items = table("bureau_consultations").filter((row) => String(row.created_at) >= String(args.p_from) && String(row.created_at) < String(args.p_to) && row.status !== "processando");
      const bySource = (source: string) => items.filter((row) => row.source === source);
      return [{ store_count: bySource("store").length, charged_cents: sum(bySource("store").map((row) => Number(row.charged_cents) - Number(row.refunded_cents))),
        store_cost_cents: sum(bySource("store").map((row) => Number(row.provider_cost_cents ?? 0))), operator_count: bySource("operator").length, operator_cost_cents: sum(bySource("operator").map((row) => Number(row.provider_cost_cents ?? 0))) }];
    }
    case "get_bureau_consultation_result": {
      return table("bureau_consultations").find((row) => row.id === args.p_consultation_id)?.results ?? null;
    }
    case "collection_queue_today": {
      return table("sales").filter((sale) => sale.status === "active" && !table("agreements").some((agreement) => agreement.sale_id === sale.id && agreement.status === "active")).flatMap((sale) => {
        const late = table("installments").filter((row) => row.sale_id === sale.id && isOpen(row) && !row.agreement_id && String(row.due_on) < day);
        const customer = customerOf(applicationOf(sale.application_id)?.customer_id);
        if (!late.length || !customer) return [];
        const days = Math.max(...late.map(lateDays));
        return [{ sale_id: sale.id, application_id: sale.application_id, store_name: storeNameOf(sale.store_id), customer_name: customer.full_name, phone: customer.phone, overdue_cents: cents(late), overdue_count: late.length,
          max_days_late: days, last_contact_at: null, promised_on: null, broken_promise: false, priority: 300 + Math.min(days, 120) * 3 }];
      }).sort((a, b) => b.priority - a.priority || b.overdue_cents - a.overdue_cents);
    }
    case "stores_health": {
      const days = Math.min(Math.max(Number(args.p_days) || 30, 7), 365), start = daysAgoIso(days), before = daysAgoIso(2 * days);
      return realStores().map((store) => {
        const sales = table("sales").filter((row) => row.store_id === store.id && row.status !== "cancelled");
        const now = sales.filter((row) => String(row.created_at) >= start), previous = sales.filter((row) => String(row.created_at) >= before && String(row.created_at) < start);
        const apps = table("applications").filter((row) => row.store_id === store.id && row.submitted_at && String(row.submitted_at) >= start);
        const open = openInstallments().filter((row) => row.store_id === store.id);
        const then = table("installments").filter((row) => row.store_id === store.id && !row.agreement_id && row.status !== "cancelled" && sales.some((sale) => sale.id === row.sale_id && String(sale.created_at) < start) && (row.status !== "paid" || String(row.paid_at) > start));
        return { store_id: store.id, name: store.name, segment: store.segment ?? null, sales_now: now.length, sales_cents_now: sum(now.map((row) => Number(row.sale_amount_cents))),
          sales_before: previous.length, sales_cents_before: sum(previous.map((row) => Number(row.sale_amount_cents))),
          approved: apps.filter((row) => row.status === "approved" || row.status === "sale_completed").length, rejected: apps.filter((row) => row.status === "rejected").length,
          open_cents: cents(open), overdue_cents: cents(open.filter((row) => String(row.due_on) < day)),
          overdue_before_ratio: cents(then) > 0 ? Math.round(cents(then.filter((row) => String(row.due_on) < addDays(day, -days))) / cents(then) * 10_000) / 10_000 : null };
      }).sort((a, b) => b.overdue_cents - a.overdue_cents || b.sales_cents_now - a.sales_cents_now);
    }
    case "operator_store_goals": {
      // One fictitious monthly goal, for the first store (same goal the store panel shows).
      const store = realStores()[0], month = `${day.slice(0, 7)}-01`;
      return store ? [{ store_id: store.id, target_cents: 1_500_000, sold_cents: sum(table("sales").filter((row) => row.store_id === store.id && row.status !== "cancelled" && brazilDay(row.created_at) >= month).map((row) => Number(row.sale_amount_cents))) }] : [];
    }
    case "analyst_stats": {
      const decisions = table("application_decisions"), reasons = new Map<string, number>();
      for (const row of decisions.filter((item) => item.action === "rejected" && item.reason && String(item.created_at) >= daysAgoIso(90))) { const reason = String(row.reason).trim().slice(0, 80); reasons.set(reason, (reasons.get(reason) ?? 0) + 1); }
      return { today: decisions.filter((row) => brazilDay(row.created_at) === day).length, week: decisions.filter((row) => String(row.created_at) >= daysAgoIso(7)).length, avg_minutes_week: null,
        refusal_reasons: [...reasons].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([reason, count]) => ({ reason, count })) };
    }
    case "collection_recovery": return { contacted_sales: 0, recovered_sales: 0, recovered_cents: 0, by_channel: {} };
    case "risk_concentration": {
      const open = openInstallments(), total = cents(open);
      return realStores().map((store) => ({ store_id: store.id, name: store.name, open_cents: cents(open.filter((row) => row.store_id === store.id)) })).filter((row) => row.open_cents > 0)
        .sort((a, b) => b.open_cents - a.open_cents).slice(0, 20).map((row) => ({ ...row, share: Math.round(row.open_cents / total * 10_000) / 10_000 }));
    }
    case "sales_since_summary": {
      const storeId = typeof args.p_store_id === "string" ? args.p_store_id : null;
      const rows = table("sales").filter((row) => row.status !== "cancelled" && String(row.created_at) >= String(args.p_since) && (!storeId || row.store_id === storeId));
      return [{ sale_count: rows.length, amount_cents: sum(rows.map((row) => Number(row.sale_amount_cents))) }];
    }
    case "vintage_report": case "vintage_installment_defaults": {
      const storeId = typeof args.p_store_id === "string" ? args.p_store_id : null, since = daysAgoIso(548);
      const details = name === "vintage_installment_defaults";
      const apps = new Map(table("applications").map(app => [app.id, app]));
      const items = table("installments").flatMap((row) => {
        const sale = table("sales").find((item) => item.id === row.sale_id);
        if (!sale || sale.status === "cancelled" || (storeId && sale.store_id !== storeId) || String(sale.created_at) <= since) return [];
        if ((args.p_segment && table("stores").find(store => store.id === sale.store_id)?.segment !== args.p_segment)
          || (args.p_agent_id && apps.get(sale.application_id)?.field_agent_id !== args.p_agent_id)) return [];
        const paid = row.status === "paid";
        const late = paid && row.paid_at ? daysBetween(brazilDay(row.paid_at), String(row.due_on)) : paid || row.status === "cancelled" ? 0 : lateDays(row);
        const number = Number(row.installment_number);
        const matured = details && (number === 1 || number === 2) && String(row.due_on) < day && (row.status !== "cancelled" || row.agreement_id);
        const result = !matured ? null : row.agreement_id || paid !== Boolean(row.paid_at) ? "unverified" : late > 0 ? "late" : "on_time";
        return [{ month: monthOf(sale.created_at), sale: sale.id, cents: Number(row.amount_cents), paid, late, number, result }];
      });
      return [...new Set(items.map((item) => item.month))].sort().reverse().map((month) => {
        const rows = items.filter((item) => item.month === month), from = (min: number) => sum(rows.filter((item) => item.late >= min).map((item) => item.cents));
        const summary = (number: number, result: string) => rows.filter(row => row.number === number && row.result === result).length;
        return { month: `${month}-01`, sales: new Set(rows.map((item) => item.sale)).size, financed_cents: sum(rows.map((item) => item.cents)), late30_cents: from(30), late60_cents: from(60), late90_cents: from(90), paid_cents: sum(rows.filter((item) => item.paid).map((item) => item.cents)),
          ...(details ? { first_observed: summary(1, "on_time") + summary(1, "late"), first_late: summary(1, "late"), first_unverified: summary(1, "unverified"),
            second_observed: summary(2, "on_time") + summary(2, "late"), second_late: summary(2, "late"), second_unverified: summary(2, "unverified") } : {}) };
      });
    }
    case "commercial_funnel": {
      // Quotations and interests have no source rows in this dataset; approvals and sales come from the fictitious ones.
      const from = String(args.p_from ?? ""), until = String(args.p_until ?? day), storeId = typeof args.p_store === "string" ? args.p_store : null;
      const inRange = (iso: unknown) => brazilDay(iso) >= from && brazilDay(iso) <= until, inStore = (row: Row) => !storeId || row.store_id === storeId;
      const sales = table("sales").filter((row) => row.status !== "cancelled" && inRange(row.created_at) && inStore(row));
      return { interests: 0, quotes: 0, proposals: table("applications").filter((row) => inRange(row.created_at) && inStore(row)).length,
        approved: table("application_decisions").filter((row) => row.action === "approved" && inRange(row.created_at) && inStore(row)).length, sales: sales.length, sales_cents: sum(sales.map((row) => Number(row.sale_amount_cents))),
        cohort: { interests: 0, quotes: 0, proposals: 0, approved: 0, sales: 0 } };
    }
    case "monthly_closing": return closingFor(String(args.p_month));
    case "monthly_closing_by_store": {
      const closing = closingFor(String(args.p_month)), shares = [0.6, 0.3, 0.1];
      return realStores().map((store, index) => {
        const share = shares[index] ?? 0.05, received = cents100((closing.installments_cents + closing.entries_cents + closing.agreements_cents) * share), payouts = cents100(closing.payouts_generated_cents * share), fees = cents100(closing.fees_cents * share);
        return { store_id: store.id, name: store.name, received_cents: received, payouts_cents: payouts, commission_cents: cents100(closing.commission_cents * share), fees_cents: fees, result_cents: received - payouts + fees };
      });
    }
    case "operator_cash_forecast": {
      const [year, month] = day.split("-").map(Number), open = openInstallments().filter((row) => String(row.due_on) >= day);
      return Array.from({ length: 12 }, (_, index) => {
        const first = new Date(Date.UTC(year, month - 1 + index, 1)).toISOString().slice(0, 10), key = first.slice(0, 7);
        return { month: first, installments_cents: cents(open.filter((row) => String(row.due_on).slice(0, 7) === key)),
          agreements_cents: cents(table("agreement_installments").filter((row) => row.status === "open" && String(row.due_on) >= day && String(row.due_on).slice(0, 7) === key)),
          overdue_cents: index === 0 ? cents(openInstallments().filter((row) => String(row.due_on) < day)) : 0 };
      });
    }
    case "write_off_summary": {
      const off = table("installments").filter((row) => row.written_off_at), within = (iso: unknown) => Boolean(iso) && brazilDay(iso) >= String(args.p_from) && brazilDay(iso) <= String(args.p_to);
      const written = off.filter((row) => within(row.written_off_at)), recovered = off.filter((row) => row.status === "paid" && within(row.paid_at));
      return [{ written_off_count: written.length, written_off_cents: cents(written), open_cents: cents(off.filter(isOpen)), recovered_count: recovered.length, recovered_cents: cents(recovered) }];
    }
    case "operator_treasury_summary": {
      // Provider (Asaas) receipts and fees exist only in production: the preview never simulates them.
      const month = String(args.p_month).slice(0, 10), expenses = (status: string) => cents(table("operator_expenses").filter((row) => row.competence === month && row.status === status));
      return { received_cents: 0, net_cents: 0, receipt_fees_cents: 0, transfer_fees_cents: 0, fees_cents: 0, pending_operations: 0, pending_transfers: 0, charges_cents: 0,
        committed_payouts_cents: cents(table("store_payouts").filter((row) => ["pending", "processing", "failed"].includes(String(row.status)))), expenses_paid_cents: expenses("paid"), expenses_planned_cents: expenses("planned") };
    }
    case "operator_field_summary": return []; // no street team in this dataset
    case "operator_referrals": return { counts: {}, total: 0, rows: [] };
    case "operator_preapproval_list": return []; // no credit offers in this dataset
    case "operator_search_customers": {
      const query = lower(args.p_search), digits = digitsOf(args.p_search);
      if (query.length < 2) return [];
      return table("customers").filter(row => lower(row.full_name).includes(query) ||
        (digits.length >= 3 && (digitsOf(row.cpf).includes(digits) || digitsOf(row.phone).includes(digits))))
        .sort((a, b) => String(a.full_name).localeCompare(String(b.full_name), "pt-BR")).slice(0, 30)
        .map(({ id, store_id, full_name, cpf, phone }) => ({ id, store_id, full_name, cpf, phone }));
    }
    case "operator_finance_customer": {
      const customer = table("customers").find(row => row.id === args.p_customer_id);
      if (!customer) return null;
      const group = table("customers").filter(row => row.cpf === customer.cpf);
      return { name: customer.full_name, cpf: `***.***.***-${digitsOf(customer.cpf).slice(-2)}`, phone: customer.phone,
        customer_ids: group.map(row => row.id), store_ids: [...new Set(group.map(row => row.store_id))] };
    }
    case "operator_customer_list": {
      const query = lower(args.p_search), digits = digitsOf(args.p_search), filter = String(args.p_filter ?? "");
      const byCpf = new Map<string, Row[]>();
      // Like the database: with p_store_id only that store's records (and so its sales) count.
      const storeId = args.p_store_id ? String(args.p_store_id) : "";
      for (const customer of table("customers").filter((row) => !storeId || row.store_id === storeId)) byCpf.set(String(customer.cpf), [...(byCpf.get(String(customer.cpf)) ?? []), customer]);
      const people = [...byCpf].flatMap(([cpf, list]) => {
        const latest = [...list].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))[0];
        if (query && !lower(latest.full_name).includes(query) && !(digits.length >= 3 && (cpf.includes(digits) || digitsOf(latest.phone).includes(digits)))) return [];
        const apps = table("applications").filter((app) => app.status === "sale_completed" && list.some((customer) => customer.id === app.customer_id));
        const sales = table("sales").filter((sale) => ["active", "paid"].includes(String(sale.status)) && apps.some((app) => app.id === sale.application_id));
        const items = table("installments").filter((row) => sales.some((sale) => sale.id === row.sale_id)), open = items.filter(isOpen);
        const row = { cpf, name: latest.full_name, phone: latest.phone, city: [latest.city, latest.state].filter(Boolean).join("/"), birth_date: latest.birth_date ?? null, store_ids: [...new Set(list.map((customer) => customer.store_id))],
          purchases: sales.filter((sale) => sale.status === "active").length, paid_off: sales.filter((sale) => sale.status === "paid").length,
          on_time: items.filter((item) => item.status === "paid" && brazilDay(item.paid_at) <= String(item.due_on)).length, open_cents: cents(open), overdue_cents: cents(open.filter((item) => String(item.due_on) < day)) };
        const keep = filter === "ativos" ? row.open_cents > 0 : filter === "atraso" ? row.overdue_cents > 0 : filter === "aniversariantes" ? String(row.birth_date).slice(5, 7) === day.slice(5, 7)
          : filter === "bons" ? row.overdue_cents === 0 && (row.paid_off >= 1 || row.on_time >= 3) : true;
        return keep ? [row] : [];
      }).sort((a, b) => (filter === "aniversariantes" ? String(a.birth_date).slice(8).localeCompare(String(b.birth_date).slice(8)) : 0) || String(a.name).localeCompare(String(b.name), "pt-BR"));
      const offset = Math.max(0, Number(args.p_offset) || 0);
      return { total: people.length, rows: people.slice(offset, offset + Math.min(Math.max(Number(args.p_limit) || 50, 1), 50_000)) };
    }
    case "operator_similar_customers": {
      const groups = new Map<string, { reason: string; match_key: string; customers: Row[] }>();
      const add = (reason: string, key: string, customer: Row) => {
        const id = `${reason}|${key}`, group = groups.get(id) ?? { reason, match_key: key, customers: [] };
        groups.set(id, { ...group, customers: [...group.customers, { id: customer.id, cpf: customer.cpf, full_name: customer.full_name, store_name: storeNameOf(customer.store_id) }] });
      };
      for (const customer of table("customers")) { add("telefone", String(customer.phone), customer); if (customer.birth_date) add("nome", `${customer.full_name} · ${customer.birth_date}`, customer); }
      return [...groups.values()].filter((group) => new Set(group.customers.map((customer) => customer.cpf)).size > 1);
    }
    case "operator_invalid_contacts": {
      return table("customers").flatMap((customer) => {
        const phone = digitsOf(customer.phone), email = typeof customer.email === "string" ? customer.email : null;
        const problems = [phone.length < 10 || phone.length > 11 ? "telefone" : null, phone.length === 11 && phone[2] !== "9" ? "celular" : null, !usableCustomerEmail(email) ? "email" : null].filter(Boolean);
        return problems.length ? [{ customer_id: customer.id, cpf: customer.cpf, full_name: customer.full_name, phone: customer.phone, email, store_name: storeNameOf(customer.store_id), problems }] : [];
      }).sort((a, b) => String(a.full_name).localeCompare(String(b.full_name), "pt-BR")).slice(0, 500);
    }
    case "case_followup_aftersales": case "case_followup_history": return { items: [], count: 0 }; // no aftersale events in this dataset
    case "system_health": {
      const day = today();
      const check = (key: string, total: number) => ({ check_key: key, item_count: total });
      return [check("payouts_failed", table("store_payouts").filter((row) => row.status === "failed").length), check("payouts_stuck", 0), check("payout_events_unmatched", 0),
        check("notifications_failed", table("notification_jobs").filter((row) => row.status === "failed").length), check("notifications_stuck", 0),
        check("notifications_pending", table("notification_jobs").filter((row) => row.status === "sending" || (row.status === "scheduled" && String(row.scheduled_on) <= day)).length),
        check("payouts_pending", table("store_payouts").filter((row) => row.status === "pending" || row.status === "processing").length),
        check("asaas_webhooks_pending", 0), check("boleto_issuance_pending", 0), check("bureau_pending", 0), check("payments_review", 0),
        check("payments_unknown_charge", 0), check("payments_duplicate", 0), check("stores_blocked", 0)];
    }
    case "operator_alert_phones": return "";
    case "user_recent_sessions": return [{ created_at: daysAgoIso(0.2), refreshed_at: daysAgoIso(0.05), ip: "203.0.113.10", user_agent: "Mozilla/5.0 Chrome/120.0 Safari/537.36" }];
    case "application_income_commitment": {
      const app = applicationOf(args.p_application_id), customer = customerOf(app?.customer_id);
      if (!app || !customer) return null;
      const proposed = Math.round(Number(app.proposed_installment_cents) * monthlyFactor(app.proposed_payment_frequency));
      const others = table("sales").filter((sale) => sale.status === "active" && sale.application_id !== app.id && customerOf(applicationOf(sale.application_id)?.customer_id)?.cpf === customer.cpf
        && table("installments").some((row) => row.sale_id === sale.id && isOpen(row)));
      const other = Math.round(sum(others.map((sale) => Number(sale.installment_cents) * monthlyFactor(sale.payment_frequency)))), income = Number(customer.monthly_income_cents ?? 0);
      return { income_cents: income || null, proposed_monthly_cents: proposed, other_monthly_cents: other, other_sales: others.length, ratio: income > 0 ? Math.round((proposed + other) / income * 10_000) / 10_000 : null };
    }
    case "application_attention_signals": {
      const commitment = operatorData("application_income_commitment", args) as { ratio: number | null } | null;
      return commitment?.ratio != null && commitment.ratio > 0.3 ? [{ kind: "commitment", text: `Parcelas somam ${Math.round(commitment.ratio * 100)}% da renda informada.` }] : [];
    }
    case "sale_cancellation_preview": {
      const sale = table("sales").find((row) => row.id === args.p_sale_id);
      if (!sale) return null;
      const items = table("installments").filter((row) => row.sale_id === sale.id), open = items.filter(isOpen), pending = table("store_payouts").filter((row) => row.sale_id === sale.id && ["pending", "processing", "failed"].includes(String(row.status)));
      return { status: sale.status, open_installments: open.length, open_cents: cents(open), paid_installments: items.filter((row) => row.status === "paid").length,
        scheduled_reminders: table("notification_jobs").filter((job) => job.status === "scheduled" && open.some((row) => row.id === job.installment_id)).length,
        pending_payouts: pending.length, pending_payouts_cents: cents(pending), entry_status: sale.entry_status, entry_cents: sale.entry_cents };
    }
    case "document_retention_preview": return { policy: { attachment_days: null, document_days: null, expired_approval_days: null, rejected_days: null, automatic_enabled: false, version: 1 }, eligible_count: 0, items: [], jobs: [] };
    default: return undefined;
  }
}
