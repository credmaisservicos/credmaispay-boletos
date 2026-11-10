import "server-only";
import { PREVIEW_TABLES } from "@/lib/preview/fixtures";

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
/** Store share of an installment: its principal part, net of the 5% CredMaisPay commission (fictitious rule). */
const storeShare = (installment: Row) => {
  const sale = table("sales").find((row) => row.id === installment.sale_id);
  if (!sale) return 0;
  const principal = Number(sale.sale_amount_cents) - Number(sale.entry_cents);
  return Math.round(Number(installment.amount_cents) * principal / Number(sale.total_installments_cents) * 0.95);
};

export function previewRpc(name: string, args: Record<string, unknown>, scope: string | null): { data: unknown } | null {
  const storeFilter = scope ?? (typeof args.p_store_id === "string" ? args.p_store_id : null);
  const inScope = (row: Row) => !storeFilter || row.store_id === storeFilter;
  const mine = (name: string) => table(name).filter((row) => row.store_id === scope);
  const liveSales = () => mine("sales").filter((row) => row.status !== "cancelled");
  const appOf = (sale: Row) => table("applications").find((row) => row.id === sale.application_id);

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
      operator_role: row.operator_role ?? "admin", last_sign_in_at: null, mfa_enabled: false,
    })) };
  }

  // Read-only fixtures for the customer list; never used for authenticated production data.
  if (name === "store_customer_neighborhoods" && scope) {
    return { data: [...new Set(mine("customers").map((row) => String(row.neighborhood ?? "").trim()).filter(Boolean))].sort().map((neighborhood) => ({ neighborhood })) };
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
        && (args.p_min_spent_cents == null || row.spent_cents >= Number(args.p_min_spent_cents));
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

  if (name === "support_inbox_page" || (name === "customer_request_inbox_page" && !scope)) {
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
    return { data: { items, count: rows.length } };
  }

  if (name === "store_member_emails") {
    if (scope && scope !== args.p_store_id) return null;
    return { data: memberEmails(args.p_store_id).map((row) => ({ user_id: row.user_id, email: row.email })) };
  }

  if (name === "store_member_access") {
    if (scope && scope !== args.p_store_id) return null;
    return { data: memberEmails(args.p_store_id).map((row, index) => ({ user_id: row.user_id, email: row.email, invited_at: row.created_at, last_sign_in_at: daysAgoIso(index * 2 + 0.1) })) };
  }

  if (name === "store_billing_block") return { data: false };
  if (name === "store_effective_fees") return { data: [{ commission_rate_bps: 500, monthly_fee_cents: 9990 }] };
  // This fictitious dataset has no credit offers. Never call the real service in preview.
  if (name === "store_customer_preapprovals" && scope) return { data: [] };
  if (name === "my_max_installments" && scope) {
    const settings = table("platform_settings")[0];
    const segment = String(table("stores").find(row => row.id === scope)?.segment ?? "");
    return { data: (settings.max_installments_by_segment as Record<string, number> | undefined)?.[segment] ?? settings.max_installments };
  }
  if (name === "public_simulation_rates") {
    const settings = table("platform_settings")[0];
    return { data: { monthly_bps: settings.default_addon_rate_bps, weekly_bps: settings.default_weekly_rate_bps, fortnightly_bps: settings.default_fortnightly_rate_bps } };
  }
  if (name === "my_branches" && scope) {
    const store = table("stores").find((row) => row.id === scope);
    return { data: [{ store_id: scope, name: store?.name ?? "Loja", role: "store_admin", current: true }] };
  }

  if (name === "application_document_access" && scope) {
    const application = mine("applications").find((row) => row.id === args.p_application_id);
    if (!application) return null;
    // A draft only has the store's own look at the photos it took.
    const base = Date.parse(String(application.submitted_at ?? application.updated_at));
    const access = (minutes: number, document_type: string, actor: string, actor_kind: string) => ({ accessed_at: new Date(base + minutes * 60_000).toISOString(), document_type, actor, actor_kind });
    const rows = [access(-1, "identity", "responsavel@exemplo.com.br", "store")];
    if (application.status !== "submitted") rows.push(access(6, "identity", "Operador CredMaisPay", "operator"), access(8, "bank_statement", "Operador CredMaisPay", "operator"), access(11, "payslip", "Operador CredMaisPay", "operator"));
    return { data: rows.reverse() };
  }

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

  if (name === "store_portfolio_health" && scope) {
    const days = [30, 90, 180].includes(Number(args.p_days)) ? Number(args.p_days) : 30;
    const day = today();
    const applications = mine("applications");
    const decisions = mine("application_decisions");
    const period = (offset: number) => {
      const start = daysAgoIso(days * (offset + 1));
      const end = daysAgoIso(days * offset);
      const within = (iso: unknown) => Boolean(iso) && String(iso) >= start && String(iso) < end;
      const sent = applications.filter((row) => within(row.submitted_at));
      const minutes = sent.flatMap((app) => {
        const first = decisions.filter((row) => row.application_id === app.id).map((row) => String(row.created_at)).sort()[0];
        return first ? [(Date.parse(first) - Date.parse(String(app.submitted_at))) / 60_000] : [];
      });
      const sold = liveSales().filter((row) => within(row.created_at));
      return {
        offset, submitted: sent.length, approved: sent.filter((row) => row.status === "approved" || row.status === "sale_completed").length,
        rejected: sent.filter((row) => row.status === "rejected").length, sales: sold.length, sales_cents: sum(sold.map((row) => Number(row.sale_amount_cents))),
        avg_minutes: minutes.length ? Math.round(sum(minutes) / minutes.length) : null,
      };
    };
    const open = mine("installments").filter(isOpen);
    const overdue = open.filter((row) => String(row.due_on) < day);
    const lateCustomers = new Set(overdue.map((row) => appOf(table("sales").find((sale) => sale.id === row.sale_id) ?? {})?.customer_id));
    return { data: { days, open_cents: cents(open), overdue_cents: cents(overdue), late_customers: lateCustomers.size, periods: [period(0), period(1)] } };
  }

  if (name === "store_repurchase_candidates" && scope) {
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
      }];
    }) };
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

  if ((name === "store_payout_page" && scope) || (name === "operator_payout_page" && !scope)) {
    const operator = name === "operator_payout_page", exportMode = args.p_export === true;
    const storeId = operator ? args.p_store_id : scope;
    const query = String(args.p_query ?? "").toLocaleLowerCase("pt-BR"), digits = query.replace(/[^0-9]/g, "");
    const statuses = Array.isArray(args.p_statuses) ? args.p_statuses : null;
    const filtered: Row[] = table("store_payouts").flatMap(payout => {
      if (storeId && payout.store_id !== storeId || statuses && !statuses.includes(payout.status) || args.p_source && payout.source !== args.p_source
        || args.p_from && brazilDay(payout.created_at) < String(args.p_from) || args.p_to && brazilDay(payout.created_at) > String(args.p_to)) return [];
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
        ...(operator ? { attempts: payout.attempts, last_error_code: payout.last_error_code ?? null, provider_transfer_id: payout.provider_transfer_id ?? null, processing_started_at: payout.processing_started_at ?? null, store_name: store?.name ?? null, payout_method: store?.payout_method ?? null } : {}),
      }];
    });
    const oldest = operator && !exportMode && statuses?.length === 1 && statuses[0] === "pending";
    filtered.sort((a, b) => (oldest ? 1 : -1) * String(a.created_at).localeCompare(String(b.created_at)) || (operator ? 1 : -1) * String(a.id).localeCompare(String(b.id)));
    const size = exportMode ? operator ? 20000 : 10000 : operator ? 100 : 50;
    const page = exportMode ? 1 : Math.min(Math.max(1, Number(args.p_page) || 1), Math.max(1, Math.ceil(filtered.length / size)));
    const per = new Map<string, Row>();
    if (!operator) for (const row of filtered) {
      const key = String(row.customer_id ?? ""), item = per.get(key);
      if (item) { item.amount_cents = Number(item.amount_cents) + Number(row.amount_cents); item.payout_count = Number(item.payout_count) + 1; if (String(row.application_id) < String(item.application_id)) item.application_id = row.application_id; }
      else per.set(key, { customer_name: row.customer_name ?? "Cliente", application_id: row.application_id, amount_cents: Number(row.amount_cents), payout_count: 1 });
    }
    const rows = filtered.slice((page - 1) * size, page * size).map(row => { const result = { ...row }; delete result.customer_id; return result; });
    return { data: { rows, count: filtered.length, page, amount_cents: cents(filtered), by_customer: [...per.values()].sort((a, b) => Number(b.amount_cents) - Number(a.amount_cents)).slice(0, 10) } };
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
        credmais_share_cents: paid.reduce((sum, row) => sum + Number(row.amount_cents) - shareOf(row.id), 0),
        open_cents: cents(open),
        overdue_cents: cents(open.filter((row) => String(row.due_on) < day)),
        payout_pending_cents: cents(myPayouts.filter((row) => ["pending", "processing", "failed"].includes(String(row.status)))),
        payout_completed_cents: cents(myPayouts.filter((row) => row.status === "completed" && after(row.completed_at))),
      };
    }) };
  }

  // Fictitious monthly series for the dashboards and charts: 12 months ending in the current one, integer cents.
  if (name === "operator_monthly_series" && !scope) {
    const scale = typeof args.p_store_id === "string" ? 0.3 : 1;
    const months = monthKeys(Math.min(Math.max(Number(args.p_months) || 12, 1), 36));
    return { data: months.map((month, i) => {
      const f = curve(i, months.length), applications = Math.round(120 * f * scale), approved = Math.round(applications * 0.66), sales = Math.round(applications * 0.5);
      return { month: `${month}-01`, applications, approved, rejected: Math.round(applications * 0.22), sales, sold_cents: cents100(sales * 118_000), overdue_cents: cents100(1_150_000 * f * scale) };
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
  const lateDays = (row: Row) => Math.round((Date.parse(`${today()}T12:00:00Z`) - Date.parse(`${row.due_on}T12:00:00Z`)) / 86_400_000);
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
    const visible = mine("sales").flatMap(sale => {
      const app = mine("applications").find(row => row.id === sale.application_id);
      const customer = app && mine("customers").find(row => row.id === app.customer_id);
      if (!app || !customer) return [];
      const event = mine("store_aftersale_events").filter(row => row.sale_id === sale.id).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)) || String(b.id).localeCompare(String(a.id)))[0];
      return [{ id: sale.id, application_id: sale.application_id, status: sale.status, created_at: sale.created_at, sale_amount_cents: String(sale.sale_amount_cents), protocol: app.protocol, description: app.sale_description, customer_id: customer.id, customer_name: customer.full_name, aftersale_kind: event?.kind ?? null, scheduled_on: event?.scheduled_on ?? null }];
    });
    const query = String(args.p_query ?? "").toLocaleLowerCase("pt-BR");
    const rows = visible.filter(row => (!query || [row.description, row.protocol, row.customer_name].some(value => String(value ?? "").toLocaleLowerCase("pt-BR").includes(query)))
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

  return null;
}
