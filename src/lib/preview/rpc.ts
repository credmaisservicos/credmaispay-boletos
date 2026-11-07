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

  return null;
}
