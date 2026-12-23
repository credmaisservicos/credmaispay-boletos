// Part of the preview RPC emulation (see ../rpc.ts).
import "server-only";

import {
  PreviewRpcContext,
  PreviewRpcResult,
  Row,
  daysAgoIso,
  daysBetween,
  isOpen,
  lateDays,
  memberEmails,
  sum,
  table,
  today,
} from "./shared";

export function storePeopleRpc(ctx: PreviewRpcContext): PreviewRpcResult {
  const { name, args, scope, networkAdmin, inScope, mine, appOf, exampleBranch } = ctx;
  // Read-only fixtures for the customer list; never used for authenticated production data.
  if (name === "store_customer_neighborhoods" && scope) {
    return {
      data: [
        ...new Set(
          mine("customers")
            .map((row) => String(row.neighborhood ?? "").trim())
            .filter(Boolean),
        ),
      ]
        .sort()
        .map((neighborhood) => ({ neighborhood })),
    };
  }
  if (name === "store_overdue_customers" && scope) {
    const sales = new Map(
      mine("sales")
        .filter((row) => row.status === "active")
        .map((row) => [row.id, appOf(row)?.customer_id]),
    );
    const agreements = new Map(
      mine("agreements")
        .filter((row) => row.status === "active")
        .map((row) => [row.id, row.sale_id]),
    );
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
    const customers = mine("customers")
      .flatMap((row) => {
        const total = overdue.get(row.id);
        if (!total) return [];
        const days = daysBetween(today(), total.oldest_due_on);
        const name = String(row.full_name);
        if (
          days < Number(args.p_min_days ?? 0) ||
          total.overdue_cents < Number(args.p_min_cents ?? 0) ||
          (!name.toLocaleLowerCase("pt-BR").includes(query) && (digits.length < 3 || !String(row.cpf).includes(digits)))
        )
          return [];
        const contact = args.p_export ? {} : { cpf: row.cpf, phone: row.phone, neighborhood: row.neighborhood ?? null };
        return [{ ...total, ...contact, id: row.id, full_name: name, overdue_days: days }];
      })
      .sort((a, b) => a.full_name.localeCompare(b.full_name, "pt-BR") || String(a.id).localeCompare(String(b.id)));
    const page = args.p_export ? 1 : Math.min(Math.max(1, Number(args.p_page) || 1), Math.max(1, Math.ceil(customers.length / 20)));
    return { data: { page, count: customers.length, rows: args.p_export ? customers : customers.slice((page - 1) * 20, page * 20) } };
  }
  if (name === "store_customer_list" && scope) {
    if (args.p_store_id !== scope) return { data: [] };
    const query = String(args.p_query ?? "")
        .trim()
        .toLocaleLowerCase("pt-BR"),
      digits = query.replace(/\D/g, "");
    const filter = String(args.p_filter ?? ""),
      hood = String(args.p_neighborhood ?? "")
        .trim()
        .toLocaleLowerCase("pt-BR");
    const size = Math.min(200, Math.max(1, Number(args.p_page_size) || 50)),
      page = Math.max(1, Number(args.p_page) || 1);
    const sixMonthsAgo = new Date(`${today()}T12:00:00Z`);
    sixMonthsAgo.setUTCMonth(sixMonthsAgo.getUTCMonth() - 6);
    const rows = mine("customers")
      .map((customer): Row & { purchase_count: number; spent_cents: number; is_late: boolean; open: boolean } => {
        const apps = mine("applications")
          .filter((app) => app.customer_id === customer.id)
          .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
        const sales = mine("sales").filter((sale) => apps.some((app) => app.id === sale.application_id));
        const installments = table("installments").filter(
          (item) => sales.some((sale) => sale.id === item.sale_id && sale.status === "active") && isOpen(item),
        );
        const agreements = table("agreements").filter(
          (item) => item.status === "active" && sales.some((sale) => sale.id === item.sale_id && sale.status === "active"),
        );
        const openAgreement = table("agreement_installments").some(
          (item) => agreements.some((agreement) => agreement.id === item.agreement_id) && isOpen(item),
        );
        const open =
          installments.length > 0 ||
          openAgreement ||
          sales.some((sale) => sale.status === "active" && Number(sale.entry_cents) > 0 && sale.entry_status === "pending");
        return {
          ...customer,
          purchase_count: sales.length,
          spent_cents: sum(sales.filter((sale) => sale.status !== "cancelled").map((sale) => Number(sale.sale_amount_cents))),
          is_late: installments.some((item) => String(item.due_on) < today()),
          last_status: apps[0]?.status ?? null,
          last_at: apps[0]?.created_at ?? null,
          application_count: apps.length,
          open,
        };
      })
      .filter((row) => {
        const birth = String(row.birth_date ?? "");
        const matchesSegment =
          !filter ||
          filter === "arquivados" ||
          (filter === "atraso" && row.is_late) ||
          (filter === "recorrentes" && row.purchase_count >= 2) ||
          (filter === "aniversario" && birth.slice(5, 7) === today().slice(5, 7)) ||
          (filter === "aniversario_hoje" && birth.slice(5) === today().slice(5)) ||
          (filter === "inativos" && String(row.last_at ?? row.created_at) < sixMonthsAgo.toISOString()) ||
          (filter === "lembretes" &&
            mine("store_customer_notes").some((note) => note.customer_id === row.id && !note.done && note.remind_on));
        return (
          (filter === "arquivados" ? Boolean(row.archived_at) : !row.archived_at || row.open) &&
          matchesSegment &&
          (!query ||
            String(row.full_name).toLocaleLowerCase("pt-BR").includes(query) ||
            (digits.length >= 3 && [row.cpf, row.phone].some((value) => String(value).replace(/\D/g, "").includes(digits)))) &&
          (!hood ||
            String(row.neighborhood ?? "")
              .trim()
              .toLocaleLowerCase("pt-BR") === hood) &&
          (args.p_min_spent_cents == null || row.spent_cents >= Number(args.p_min_spent_cents)) &&
          (!args.p_tag ||
            mine("store_customer_tags").some(
              (item) => item.customer_id === row.id && (item.tags as string[]).some((name) => name.toLowerCase() === args.p_tag),
            ))
        );
      })
      .sort((a, b) => String(a.full_name).localeCompare(String(b.full_name), "pt-BR"));
    return { data: rows.slice((page - 1) * size, page * size).map((row) => ({ ...row, total_count: rows.length })) };
  }
  if (name === "operator_customer_contact_info" && !scope) {
    const customer = table("customers").find((row) => row.id === args.p_customer_id);
    return { data: customer ? { phone: customer.phone, email: customer.email, history: [] } : null };
  }
  if (name === "customer_request_history_pages" && !scope) {
    const ids = Array.isArray(args.p_request_ids) ? args.p_request_ids : [];
    return {
      data: Object.fromEntries(
        ids.map((id) => {
          const events = table("customer_request_events")
            .filter((row) => row.request_id === id)
            .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)) || String(b.id).localeCompare(String(a.id)));
          const page = id === args.p_focus ? Math.max(1, Number(args.p_page) || 1) : 1;
          return [String(id), { count: events.length, items: events.slice((page - 1) * 20, page * 20) }];
        }),
      ),
    };
  }
  if (name === "support_center_page") {
    const term = String(args.p_query ?? "")
      .trim()
      .toLowerCase();
    const candidates = table("support_tickets")
      .filter(inScope)
      .flatMap((row) => {
        const store = table("stores").find((item) => item.id === row.store_id);
        const parent = table("stores").find((item) => item.id === store?.parent_store_id);
        const application = table("applications").find((item) => item.id === row.application_id);
        if (
          !scope &&
          ((args.p_store_id && args.p_store_id !== row.store_id) ||
            (args.p_category && args.p_category !== (row.category ?? "outro")) ||
            (args.p_owner && args.p_owner !== row.assignee_id) ||
            (args.p_unassigned && row.assignee_id) ||
            (args.p_priority && args.p_priority !== row.priority))
        )
          return [];
        if (
          term &&
          ![row.subject, store?.name, store?.city, application?.protocol, row.id, "CH-" + String(row.id).slice(-8)]
            .join(" ")
            .toLowerCase()
            .includes(term)
        )
          return [];
        return [
          {
            ...row,
            store_name: store?.name,
            store_city: store?.city,
            parent_name: parent?.name,
            protocol: application?.protocol,
            category: row.category ?? "outro",
            unread: false,
            paused: false,
            paused_until: null,
          } as Row,
        ];
      });
    const counts = { responder: 0, aguardando: 0, pausados: 0, encerrados: 0, abertos: 0, todos: candidates.length };
    for (const row of candidates) {
      if (row.status === "open") counts.responder++;
      if (row.status === "answered") counts.aguardando++;
      if (row.status === "closed") counts.encerrados++;
      else counts.abertos++;
    }
    const visible = candidates.filter(
      (row) =>
        args.p_filter === "todos" ||
        (args.p_filter === "responder" && row.status === "open") ||
        (args.p_filter === "aguardando" && row.status === "answered") ||
        (args.p_filter === "encerrados" && row.status === "closed") ||
        (args.p_filter === "abertos" && row.status !== "closed"),
    );
    const rank = (row: Row) => (!scope && row.status === "open" ? (row.priority === "alta" ? 0 : 1) : 2);
    visible.sort(
      (a, b) =>
        rank(a) - rank(b) ||
        (rank(a) < 2
          ? String(a.last_message_at).localeCompare(String(b.last_message_at))
          : String(b.last_message_at).localeCompare(String(a.last_message_at))) ||
        String(b.id).localeCompare(String(a.id)),
    );
    const size = Number(args.p_page_size) || 20;
    const offset = (Number(args.p_page || 1) - 1) * size;
    return { data: { items: visible.slice(offset, offset + size), count: visible.length, counts } };
  }
  if (name === "support_inbox_page" || ((name === "customer_request_inbox_page" || name === "operator_customer_request_inbox") && !scope)) {
    const support = name === "support_inbox_page";
    const query = String(args.p_query ?? "")
      .trim()
      .toLowerCase();
    const filter = String(args.p_filter ?? "abertos");
    const rows = table(support ? "support_tickets" : "customer_requests")
      .filter(inScope)
      .filter((row) => {
        const store = table("stores").find((store) => store.id === row.store_id);
        const sale = table("sales").find((sale) => sale.id === row.sale_id);
        const app = table("applications").find((app) => app.id === (support ? row.application_id : sale?.application_id));
        const stateMatches =
          filter === "todos" ||
          (filter === "abertos" && (support ? row.status !== "closed" : row.status === "open")) ||
          (filter === "encerrados" && (row.status === "closed" || (!support && row.status === "cancelled"))) ||
          (filter === "respondidos" && row.status === "answered") ||
          (filter === "nao-reconhece" && row.kind === "nao_reconheco");
        const text = [row.subject, row.customer_name, row.cpf, row.message, store?.name, app?.protocol]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        const cpfQuery = /^[\d.\s-]+$/.test(query) ? query.replace(/\D/g, "") : "";
        return stateMatches && (!query || text.includes(query) || (cpfQuery.length >= 3 && String(row.cpf ?? "").includes(cpfQuery)));
      });
    const orderKey = support ? "last_message_at" : "created_at";
    rows.sort((a, b) => String(b[orderKey]).localeCompare(String(a[orderKey])) || String(b.id).localeCompare(String(a.id)));
    const size = Math.min(100, Math.max(1, Number(args.p_page_size) || 50));
    const page = Math.min(1_000_000, Math.max(1, Number(args.p_page) || 1));
    const items = rows.slice((page - 1) * size, page * size).map((row) =>
      support
        ? {
            ...row,
            first_reply_at:
              table("support_messages")
                .filter((message) => message.ticket_id === row.id && message.from_operator)
                .map((message) => String(message.created_at))
                .sort()[0] ?? null,
          }
        : row,
    );
    if (name === "operator_customer_request_inbox") {
      const selected = table("customer_requests").find((row) => row.id === args.p_request_id) ?? null;
      const active = selected ?? items[0];
      const contacts = active
        ? table("customers")
            .filter((row) => row.cpf === active.cpf)
            .sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)) || String(b.id).localeCompare(String(a.id)))
            .slice(0, 5)
            .map(({ id, phone }) => ({ id, phone }))
        : [];
      return { data: { items, count: rows.length, selected, contacts } };
    }
    return { data: { items, count: rows.length } };
  }
  // Fictitious second unit and a pending request, only to show the "Minhas unidades" screen in the demo.
  if (name === "my_units" && scope) {
    const store = table("stores").find((row) => row.id === scope);
    const soon = new Date(Date.now() + 20 * 86_400_000).toISOString().slice(0, 10);
    const base = { role: networkAdmin ? "store_admin" : "store_staff", active: true, blocked: false, open_fees: 0, overdue_fees: 0 };
    return {
      data: [
        {
          ...base,
          store_id: scope,
          name: store?.name ?? "Loja",
          city: "São Paulo",
          state: "SP",
          is_first: true,
          billing: "ok",
          billing_start: null,
        },
        {
          ...base,
          store_id: exampleBranch,
          name: "Loja Exemplo · Shopping",
          city: "Campinas",
          state: "SP",
          is_first: false,
          billing: "trial",
          billing_start: soon,
        },
      ],
    };
  }
  if (name === "my_unit_requests" && scope) {
    return {
      data: [
        {
          id: "00000000-0000-4000-8000-0000000000c3",
          name: "Loja Exemplo · Norte",
          city: "Guarulhos",
          state: "SP",
          status: "pending",
          reason: null,
          submitted_at: new Date().toISOString(),
        },
      ],
    };
  }
  if (name === "store_member_emails") {
    if (scope && scope !== args.p_store_id) return null;
    return { data: memberEmails(args.p_store_id).map((row) => ({ user_id: row.user_id, email: row.email })) };
  }
  if (name === "store_reporting_team" && scope) {
    return {
      data: memberEmails(scope).map((row) => ({
        user_id: row.user_id,
        name: String(row.email ?? "Pessoa da loja").split("@")[0],
        email: args.p_report === "performance" ? row.email : null,
        active: row.active,
      })),
    };
  }
  if (name === "store_member_access") {
    if (scope && scope !== args.p_store_id) return null;
    return {
      data: memberEmails(args.p_store_id).map((row, index) => ({
        user_id: row.user_id,
        email: row.email,
        invited_at: row.created_at,
        last_sign_in_at: daysAgoIso(index * 2 + 0.1),
      })),
    };
  }
  // Preview has no extra-unit links.
  // Demonstration of the consolidated view and of the team of an extra unit (fictitious figures; nothing is real).
  if (name === "owner_units_summary" && scope) {
    const store = table("stores").find((row) => row.id === scope);
    const units = [
      {
        store_id: scope,
        name: store?.name ?? "Loja",
        city: "São Paulo",
        state: "SP",
        is_first: true,
        sales_count: 12,
        sales_cents: 4_580_000,
        sales_cancelled_count: 1,
        applications_waiting: 3,
        advances_open_count: 2,
        advances_open_cents: 812_000,
        advances_completed_count: 7,
        advances_completed_cents: 2_960_000,
        advances_review_count: 0,
      },
      {
        store_id: "00000000-0000-4000-8000-0000000000b2",
        name: "Loja Exemplo · Shopping",
        city: "Campinas",
        state: "SP",
        is_first: false,
        sales_count: 0,
        sales_cents: 0,
        sales_cancelled_count: 0,
        applications_waiting: 0,
        advances_open_count: 0,
        advances_open_cents: 0,
        advances_completed_count: 0,
        advances_completed_cents: 0,
        advances_review_count: 0,
      },
    ];
    return { data: args.p_store ? units.filter((row) => row.store_id === args.p_store) : units };
  }
  if (name === "unit_team_candidates")
    return {
      data: [
        {
          user_id: "00000000-0000-4000-8000-0000000000d1",
          email: "ana@exemplo.invalid",
          display_name: "Ana (exemplo)",
          units: "Loja Exemplo",
        },
      ],
    };
  if (name === "store_team_is_centralized") return { data: false };
  if (name === "unit_staff_scope") return { data: [{ user_id: "00000000-0000-4000-8000-0000000000d2", other_units: 1 }] };
  if (name === "unit_linked_access")
    return {
      data: [
        {
          user_id: "00000000-0000-4000-8000-0000000000d2",
          email: "bruno@exemplo.invalid",
          role: "store_staff",
          staff_profile: "vendedor",
          staff_permissions: {},
          display_name: "Bruno (exemplo)",
          active: true,
          linked_at: new Date(Date.now() - 5 * 86_400_000).toISOString(),
          last_sign_in_at: null,
        },
      ],
    };
  if (name === "access_review_status") return { data: { reviewed_at: null, due_at: null, due: true } };
  if (name === "store_billing_block") return { data: false };
  if (name === "record_data_export") return { data: args.p_full_document !== true };
  if (name === "store_effective_fees") return { data: [{ commission_rate_bps: 500, monthly_fee_cents: 9990 }] };
  if (name === "store_commission_in_price_available") return { data: true };
  if (name === "store_commission_in_price_enabled") return { data: true };
  // This fictitious dataset has no credit offers. Never call the real service in preview.
  if ((name === "store_customer_preapprovals" || name === "store_preapproval_list" || name === "store_company_preapproval_list") && scope)
    return { data: [] };
  if (name === "my_max_installments" && scope) {
    const settings = table("platform_settings")[0];
    const segment = String(table("stores").find((row) => row.id === scope)?.segment ?? "");
    return { data: (settings.max_installments_by_segment as Record<string, number> | undefined)?.[segment] ?? settings.max_installments };
  }
  if (name === "public_simulation_rates") {
    const settings = table("platform_settings")[0];
    return {
      data: {
        monthly_bps: settings.default_addon_rate_bps,
        weekly_bps: settings.default_weekly_rate_bps,
        fortnightly_bps: settings.default_fortnightly_rate_bps,
        max_installments: settings.max_installments,
      },
    };
  }
  if (name === "application_document_access" && scope) {
    const application = mine("applications").find((row) => row.id === args.p_application_id);
    if (!application) return null;
    // A draft only has the store's own look at the photos it took.
    const base = Date.parse(String(application.submitted_at ?? application.updated_at));
    const access = (minutes: number, document_type: string, actor: string, actor_kind: string) => ({
      accessed_at: new Date(base + minutes * 60_000).toISOString(),
      document_type,
      actor,
      actor_kind,
    });
    const rows = [access(-1, "identity", "responsavel@exemplo.com.br", "store")];
    if (application.status !== "submitted")
      rows.push(
        access(6, "identity", "Operador CredCompras", "operator"),
        access(8, "bank_statement", "Operador CredCompras", "operator"),
        access(11, "payslip", "Operador CredCompras", "operator"),
      );
    return { data: rows.reverse() };
  }
  if (name === "store_approved_waiting_count" && scope) return { data: 2 };
  return undefined;
}
