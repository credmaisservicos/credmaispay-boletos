// Part of the preview RPC emulation (see ../rpc.ts).
import "server-only";
import { previewRpc } from "../rpc";
import { PREVIEW_OPERATOR_ID } from "@/lib/preview/fixtures";
import { PreviewRpcContext, PreviewRpcResult, Row, addDays, brazilDay, cents100, daysAgoIso, isOpen, sum, table, today } from "./shared";

export function networkAndTeamRpc(ctx: PreviewRpcContext): PreviewRpcResult {
  const { name, args, scope, networkAdmin, mine, appOf, exampleBranch } = ctx;
  if (name === "my_store_network")
    return {
      data:
        !scope || !networkAdmin
          ? []
          : [
              {
                store_id: scope,
                name: table("stores").find((row) => row.id === scope)?.name ?? "Loja Exemplo",
                city: "São Paulo",
                state: "SP",
                neighborhood: "Centro",
                is_head_office: true,
                active: true,
              },
              {
                store_id: exampleBranch,
                name: "Loja Exemplo · Shopping",
                city: "Campinas",
                state: "SP",
                is_head_office: false,
                active: true,
              },
            ],
    };
  if (name === "can_edit_delegated_branch_team") return { data: false };
  if (name === "matrix_branch_payout_preview") {
    const store = scope && networkAdmin && !args.p_request_id ? table("stores").find((row) => row.id === scope) : null;
    const pix = store?.payout_method === "pix" && typeof store.payout_destination === "string" && store.payout_pix_key_type;
    return {
      data: store
        ? {
            matrix_name: store.name,
            pix_mask: pix ? `••••${String(store.payout_destination).length > 4 ? String(store.payout_destination).slice(-4) : ""}` : null,
            pix_type: pix || null,
          }
        : null,
    };
  }
  if (name === "network_staff") {
    if (!scope || !networkAdmin) return { data: [] };
    const grant = (store_id: string, profile: string) => ({ store_id, profile, permissions: {}, active: true, staff_sees_own_only: true });
    const members = [
      {
        user_id: "00000000-0000-4000-8000-0000000000d1",
        email: "ana@exemplo.invalid",
        display_name: "Ana (exemplo)",
        status: "active",
        grants: [grant(scope, "gerente")],
      },
      {
        user_id: "00000000-0000-4000-8000-0000000000d2",
        email: "bruno@exemplo.invalid",
        display_name: "Bruno (exemplo)",
        status: "pending",
        grants: [grant(exampleBranch, "vendedor")],
      },
      {
        user_id: "00000000-0000-4000-8000-0000000000d3",
        email: "carla@exemplo.invalid",
        display_name: "Carla (exemplo)",
        status: "active",
        grants: [grant(scope, "vendedor"), grant(exampleBranch, "caixa")],
      },
    ];
    const search = String(args.p_search ?? "")
      .trim()
      .toLowerCase();
    const offset = Number(args.p_offset) || 0;
    return {
      data: members
        .filter(
          (member) =>
            (!args.p_status || member.status === args.p_status) &&
            (!args.p_store_id || member.grants.some(({ store_id }) => store_id === args.p_store_id)) &&
            `${member.display_name} ${member.email}`.toLowerCase().includes(search),
        )
        .slice(offset, offset + 21)
        .map((member) => ({ ...member, can_resend: false, can_grant: false })),
    };
  }
  if (name === "network_activity")
    return {
      data:
        !scope || !networkAdmin
          ? []
          : [
              ["application.submitted", "Carla (exemplo)", "CMP-2026-01048", 0.05],
              ["sale.completed", "Ana (exemplo)", "CMP-2026-01045", 0.2],
              ["store.member_assigned", "Ana (exemplo)", null, 1.1],
              ["application.approved", "CredCompras", "CMP-2026-01045", 1.4],
            ].map(([event_type, actor_name, protocol, days], index) => ({
              id: `activity-${index}`,
              event_type,
              created_at: daysAgoIso(Number(days)),
              actor_name,
              protocol,
            })),
    };
  if (name === "network_team_counts")
    return {
      data:
        !scope || !networkAdmin
          ? []
          : [
              { store_id: scope, active: 2, pending: 0, inactive: 0 },
              { store_id: exampleBranch, active: 1, pending: 1, inactive: 0 },
            ],
    };
  if (name === "network_staff_controls")
    return {
      data:
        !scope || !networkAdmin
          ? []
          : ((args.p_users ?? []) as string[]).map((user_id, index) => ({
              user_id,
              last_sign_in_at: index === 1 ? null : daysAgoIso(index + 0.2),
              blocked_here: false,
              works_outside: false,
            })),
    };
  if (name === "store_network_comparison" && scope && networkAdmin) {
    type PreviewUnit = { store_id: string; name: string; neighborhood?: string; is_head_office: boolean };
    type PreviewTotal = { store_id: string; category: string; status: string; count: number; cents: string };
    const units = previewRpc("my_store_network", {}, scope, networkAdmin)?.data as PreviewUnit[];
    const snapshot = previewRpc("store_network_overview", args, scope, networkAdmin)?.data as { totals: PreviewTotal[] };
    const inPeriod = (day: string) => day >= String(args.p_from) && day <= String(args.p_to);
    return {
      data: units
        .filter((unit) => !args.p_store || unit.store_id === args.p_store)
        .map((unit) => {
          const totals = snapshot.totals.filter((row) => row.store_id === unit.store_id);
          const metric = (category: string, statuses?: string[]) =>
            totals
              .filter((row) => row.category === category && (!statuses || statuses.includes(row.status)))
              .reduce((acc, row) => ({ count: acc.count + row.count, cents: acc.cents + BigInt(row.cents) }), {
                count: 0,
                cents: BigInt(0),
              });
          const sale = metric("vendas", ["active", "paid"]),
            retail = metric("balcao"),
            advance = metric("antecipacoes", ["completed"]);
          const decisions = table("application_decisions").filter(
            (row) =>
              row.store_id === unit.store_id &&
              (row.action === "approved" || row.action === "rejected") &&
              inPeriod(brazilDay(row.created_at)),
          );
          const activeSales = new Set(
            table("sales")
              .filter((row) => row.store_id === unit.store_id && row.status === "active")
              .map((row) => row.id),
          );
          const late = table("installments").filter(
            (row) =>
              row.store_id === unit.store_id &&
              activeSales.has(row.sale_id) &&
              isOpen(row) &&
              !row.agreement_id &&
              !row.written_off_at &&
              String(row.due_on) < today() &&
              inPeriod(String(row.due_on)),
          );
          return {
            store_id: unit.store_id,
            store_name: unit.name,
            neighborhood: unit.neighborhood ?? null,
            is_head_office: unit.is_head_office,
            sale_count: sale.count,
            sale_cents: String(sale.cents),
            retail_count: retail.count,
            retail_cents: String(retail.cents),
            decided_count: decisions.length,
            approved_count: decisions.filter((row) => row.action === "approved").length,
            advance_count: advance.count,
            advance_cents: String(advance.cents),
            late_sales: new Set(late.map((row) => row.sale_id)).size,
          };
        }),
    };
  }
  if (name === "store_network_overview" && scope && networkAdmin) {
    type Snapshot = {
      store_id: string;
      id: string;
      category: string;
      status: string;
      occurred_at: string;
      reference: string | null;
      amount_cents: string | null;
      detail_id: string | null;
      source: string | null;
    };
    const rows: Snapshot[] = [];
    const add = (
      row: Row,
      category: string,
      status: unknown,
      occurredAt: unknown,
      amountCents: unknown,
      ref?: unknown,
      detailId?: unknown,
      source?: unknown,
    ) => {
      if (!occurredAt) return;
      const day = brazilDay(occurredAt);
      if (day < String(args.p_from) || day > String(args.p_to)) return;
      if (args.p_category && category !== args.p_category) return;
      if (args.p_store && row.store_id !== args.p_store) return;
      if (
        args.p_status &&
        status !== args.p_status &&
        !((args.p_status === "analysis" && status === "submitted") || (args.p_status === "analysis" && status === "in_review")) &&
        !(args.p_status === "completed" && category === "vendas" && (status === "active" || status === "paid"))
      )
        return;
      rows.push({
        store_id: String(row.store_id),
        id: String(row.id),
        category,
        status: String(status),
        occurred_at: String(occurredAt),
        reference: ref == null ? null : String(ref),
        amount_cents: amountCents == null ? null : String(amountCents),
        detail_id: detailId == null ? null : String(detailId),
        source: source == null ? null : String(source),
      });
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
      add(
        payout,
        payout.source === "advance" ? "antecipacoes" : "repasses",
        payout.status,
        payout.completed_at ?? payout.created_at,
        payout.amount_cents,
        sale && appOf(sale)?.protocol,
        sale?.application_id,
        payout.source,
      );
    }
    for (const fee of mine("store_fees"))
      add(
        fee,
        "mensalidades",
        fee.status === "open" && String(fee.due_on) < today() ? "overdue" : fee.status,
        `${fee.due_on}T00:00:00-03:00`,
        fee.amount_cents,
        null,
        fee.id,
        fee.kind,
      );
    for (const form of mine("pre_applications"))
      add(form, "fichas", form.status, form.created_at, form.amount_cents, form.full_name, form.id);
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
    return {
      data: {
        totals: [...totals.values()],
        items: args.p_category ? rows.slice((page - 1) * 30, page * 30) : [],
        total_count: rows.length,
        page,
      },
    };
  }
  if (name === "store_credit_portfolios" && scope === null) return { data: [] };
  if (name === "store_money_summary" && scope === null) {
    const storeId = String(args.p_store_id);
    const sales = table("sales").filter((row) => row.store_id === storeId && row.status !== "cancelled");
    const open = table("installments").filter((row) => sales.some((sale) => sale.id === row.sale_id) && isOpen(row));
    const payouts = table("store_payouts").filter((row) => row.store_id === storeId && row.status !== "cancelled");
    return {
      data: {
        sale_count: sales.length,
        sold_cents: sales.reduce((sum, row) => sum + Number(row.sale_amount_cents), 0),
        open_count: open.length,
        open_cents: open.reduce((sum, row) => sum + Number(row.amount_cents), 0),
        overdue_cents: open.filter((row) => String(row.due_on) < today()).reduce((sum, row) => sum + Number(row.amount_cents), 0),
        paid_out_cents: payouts.filter((row) => row.status === "completed").reduce((sum, row) => sum + Number(row.amount_cents), 0),
        to_pay_cents: payouts.filter((row) => row.status !== "completed").reduce((sum, row) => sum + Number(row.amount_cents), 0),
      },
    };
  }
  if (name === "case_followup_renegotiation" && scope === null) {
    const sale = table("sales").find((row) => row.status === "active");
    if (!sale) return { data: null };
    const balance = table("installments")
      .filter((row) => row.sale_id === sale.id && isOpen(row))
      .reduce((sum, row) => sum + Number(row.amount_cents), 0);
    const customer = table("customers").find((row) => row.id === appOf(sale)?.customer_id);
    const entry = cents100(balance * 0.2);
    const part = Math.floor((balance - entry) / 4);
    return {
      data: {
        request_id: String(args.p_request_id),
        request_status: "open",
        sale_id: sale.id,
        application_id: sale.application_id,
        sale_status: "active",
        customer_name: customer?.full_name ?? "Cliente",
        created_at: new Date(Date.now() - 86_400_000).toISOString(),
        total_cents: balance,
        entry_cents: entry,
        installments: [part, part, part, balance - entry - part * 3],
        current_balance_cents: balance,
        decision: null,
      },
    };
  }
  if (name === "operator_deadline_summary" && scope === null) return { data: { overdue: 0, overdue_24h: 0, today: 0 } };
  if (name === "operator_analysis_queue" && scope === null) {
    const OPEN = ["submitted", "in_review", "needs_information"];
    const tests: Record<string, (row: Row) => boolean> = {
      "na-loja": (row) => Boolean(row.customer_waiting) && row.status === "submitted",
      aguardando: (row) => row.status === "submitted",
      "em-analise": (row) => row.status === "in_review",
      informacao: (row) => row.status === "needs_information",
    };
    const query = String(args.p_query ?? "")
      .trim()
      .toLocaleLowerCase("pt-BR");
    const open = table("applications")
      .filter((row) => OPEN.includes(String(row.status)))
      .map(
        (row): Row => ({
          ...row,
          customer_name: table("customers").find((customer) => customer.id === row.customer_id)?.full_name ?? "Cliente",
          store_name: table("stores").find((store) => store.id === row.store_id)?.name ?? "Loja",
          assigned_to: null,
          recommendation: null,
          late: false,
        }),
      );
    const order = String(args.p_order ?? "espera");
    const matching = open
      .filter(
        (row) =>
          (!query || `${row.customer_name} ${row.protocol} ${row.store_name}`.toLocaleLowerCase("pt-BR").includes(query)) &&
          (!args.p_store || row.store_id === args.p_store),
      )
      .sort((a, b) =>
        order === "maior"
          ? Number(b.proposed_sale_amount_cents) - Number(a.proposed_sale_amount_cents)
          : order === "menor"
            ? Number(a.proposed_sale_amount_cents) - Number(b.proposed_sale_amount_cents)
            : order === "recentes"
              ? String(b.submitted_at ?? b.created_at).localeCompare(String(a.submitted_at ?? a.created_at))
              : Number(Boolean(b.customer_waiting)) - Number(Boolean(a.customer_waiting)) ||
                String(a.submitted_at ?? a.created_at).localeCompare(String(b.submitted_at ?? b.created_at)),
      );
    const filtered = matching.filter(tests[String(args.p_filter)] ?? (() => true));
    const size = 50,
      pages = Math.max(1, Math.ceil(filtered.length / size)),
      page = Math.min(pages, Math.max(1, Number(args.p_page) || 1));
    const counts = Object.fromEntries(Object.entries(tests).map(([key, test]) => [key, matching.filter(test).length]));
    return {
      data: {
        items: filtered.slice((page - 1) * size, page * size),
        count: filtered.length,
        page,
        page_count: pages,
        total_open: open.length,
        late_count: 0,
        late_waiting_count: 0,
        waiting_count: open.filter(tests["na-loja"]).length,
        counts: { todos: matching.length, ...counts },
        open_counts: {
          todos: open.length,
          ...Object.fromEntries(Object.entries(tests).map(([key, test]) => [key, open.filter(test).length])),
        },
      },
    };
  }
  if (name === "operator_team" && scope === null) {
    return {
      data: table("user_memberships")
        .filter((row) => row.role === "operator")
        .map((row, index) => ({
          ...row,
          email: index === 0 ? "administrador@exemplo.com.br" : `operador${index}@exemplo.com.br`,
          last_sign_in_at: null,
          mfa_enabled: false,
        })),
    };
  }
  if (name === "operator_customer_inbox_metrics" && scope === null) {
    const now = Date.now(),
      todayKey = brazilDay(new Date(now).toISOString());
    const recent = table("customer_requests")
      .filter((row) => Date.parse(String(row.created_at)) >= now - 30 * 86_400_000)
      .sort((a, b) => Date.parse(String(b.created_at)) - Date.parse(String(a.created_at)) || String(a.id).localeCompare(String(b.id)));
    const days = new Map<string, number>();
    const kinds = new Map<string, number>([
      ["segunda_via", 0],
      ["renegociacao", 0],
      ["atualizar_dados", 0],
      ["duvida", 0],
    ]);
    for (const row of recent) {
      const day = brazilDay(row.created_at),
        kind = String(row.kind);
      days.set(day, (days.get(day) ?? 0) + 1);
      kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
    }
    const times = recent.flatMap((row) =>
      typeof row.responded_at === "string" ? [Math.max(0, Date.parse(row.responded_at) - Date.parse(String(row.created_at)))] : [],
    );
    const rated = recent.flatMap((row) => (row.feedback == null ? [] : [Number(row.feedback)]));
    const ratings = rated.filter((value) => value >= 1 && value <= 5);
    return {
      data: {
        days: Array.from({ length: 14 }, (_, index) => {
          const day = addDays(todayKey, index - 13);
          return { day, count: days.get(day) ?? 0 };
        }),
        kinds: [...kinds]
          .sort((a, b) => b[1] - a[1])
          .slice(0, 5)
          .map(([kind, count]) => ({ kind, count })),
        responded_count: times.length,
        average_response_ms: times.length ? sum(times) / times.length : null,
        rating_count: rated.length,
        average_rating: ratings.length ? sum(ratings) / ratings.length : null,
      },
    };
  }
  if (name === "operator_service_report" && scope === null) {
    type TimedRow = Row & { author: unknown; ms: number | null };
    const since = Date.parse(`${addDays(today(), -30)}T00:00:00-03:00`);
    const recent = (name: string) => table(name).filter((row) => Date.parse(String(row.created_at)) >= since);
    const elapsed = (start: unknown, end: unknown) => (typeof end === "string" ? Date.parse(end) - Date.parse(String(start)) : null);
    const replies = new Map<unknown, Row>();
    for (const message of table("support_messages")
      .filter((row) => row.from_operator)
      .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)) || String(a.id).localeCompare(String(b.id)))) {
      if (!replies.has(message.ticket_id)) replies.set(message.ticket_id, message);
    }
    const requests = recent("customer_requests").map<TimedRow>((row) => ({
      ...row,
      author: row.responded_by,
      ms: elapsed(row.created_at, row.responded_at),
    }));
    const tickets = recent("support_tickets").map<TimedRow>((row) => {
      const reply = row.opened_by_operator ? undefined : replies.get(row.id);
      return { ...row, author: reply?.author_id, ms: elapsed(row.created_at, reply?.created_at) };
    });
    const availableTimes = (rows: TimedRow[]) => rows.flatMap((row) => (row.ms === null ? [] : [row.ms]));
    const average = (times: number[]) => (times.length ? sum(times) / times.length : null);
    const summarize = (rows: TimedRow[]) => {
      const times = availableTimes(rows);
      const status = (value: string) => rows.filter((row) => row.status === value).length;
      return {
        total: rows.length,
        open: status("open"),
        answered: status("answered"),
        closed: status("closed"),
        response_count: times.length,
        average_ms: average(times),
      };
    };
    const agents = [...new Set([...requests, ...tickets].filter((row) => row.author && row.ms !== null).map((row) => String(row.author)))]
      .sort()
      .map((id) => {
        const requestTimes = availableTimes(requests.filter((row) => row.author === id));
        const ticketTimes = availableTimes(tickets.filter((row) => row.author === id));
        return {
          label: id === PREVIEW_OPERATOR_ID ? "administrador@exemplo.com.br" : `Operador …${id.slice(-6)}`,
          requests: requestTimes.length,
          request_average_ms: average(requestTimes),
          tickets: ticketTimes.length,
          ticket_average_ms: average(ticketTimes),
        };
      })
      .sort((a, b) => b.requests + b.tickets - (a.requests + a.tickets));
    const rank = (column: "category" | "store_id") => {
      const totals = new Map<string, number>();
      for (const ticket of tickets)
        if (!ticket.opened_by_operator) {
          const key = String(ticket[column] ?? "outro");
          totals.set(key, (totals.get(key) ?? 0) + 1);
        }
      return [...totals]
        .map(([key, total]) => ({ key, total }))
        .sort((a, b) => b.total - a.total || a.key.localeCompare(b.key))
        .slice(0, 8);
    };
    const stores = new Map(table("stores").map((row) => [String(row.id), [row.name, row.city].filter(Boolean).join(" · ")]));
    return {
      data: {
        requests: summarize(requests),
        tickets: summarize(tickets),
        agents,
        categories: rank("category"),
        stores: rank("store_id").map(({ key, total }) => ({ label: stores.get(key) || "Loja", total })),
      },
    };
  }
  return undefined;
}
