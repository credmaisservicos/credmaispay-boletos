// Part of the preview RPC emulation (see ../rpc.ts).
import "server-only";
import { previewRpc } from "../rpc";

import {
  PreviewRpcContext,
  PreviewRpcResult,
  Row,
  addDays,
  brazilDay,
  brazilHour,
  cents,
  daysAgoIso,
  isOpen,
  memberEmails,
  monthEnd,
  storeShare,
  sum,
  table,
  today,
} from "./shared";

export function storeFinanceRpc(ctx: PreviewRpcContext): PreviewRpcResult {
  const { name, args, scope, networkAdmin, mine, liveSales, appOf } = ctx;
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
      const product = String(appOf(sale)?.sale_description ?? "sem descrição")
        .trim()
        .toLowerCase();
      const item = products.get(product) ?? { product, count: 0, cents: 0 };
      products.set(product, { product, count: item.count + 1, cents: item.cents + Number(sale.sale_amount_cents) });
    }
    const countBy = (key: (row: Row) => number) =>
      submitted.reduce<Record<string, number>>((result, row) => ({ ...result, [key(row)]: (result[key(row)] ?? 0) + 1 }), {});
    const month = `${today().slice(0, 7)}-01`;
    const monthSales = liveSales().filter((row) => brazilDay(row.created_at) >= month);
    const doneBy = (userId: string | null) =>
      sum(monthSales.filter((sale) => userId === null || appOf(sale)?.created_by === userId).map((sale) => Number(sale.sale_amount_cents)));
    const members = memberEmails(scope).filter((row) => row.active);
    return {
      data: {
        days,
        forms: forms.length,
        forms_converted: forms.filter((form) =>
          applications.some(
            (app) =>
              customers.find((row) => row.id === app.customer_id)?.cpf === form.cpf &&
              app.submitted_at &&
              String(app.submitted_at) >= String(form.created_at),
          ),
        ).length,
        submitted: submitted.length,
        sales: sales.length,
        avg_ticket_cents: sales.length ? Math.round(sum(sales.map((row) => Number(row.sale_amount_cents))) / sales.length) : 0,
        avg_installments: sales.length ? Math.round((sum(sales.map((row) => Number(row.installment_count))) / sales.length) * 10) / 10 : 0,
        top_products: [...products.values()].sort((a, b) => b.count - a.count).slice(0, 5),
        by_hour: countBy((row) => brazilHour(row.submitted_at)),
        by_weekday: countBy((row) => new Date(`${brazilDay(row.submitted_at)}T12:00:00Z`).getUTCDay()),
        month_sales_cents: doneBy(null),
        // Fictitious goals for this month: the store and each active member.
        goals: [
          { user_id: null, target_cents: 1_500_000 },
          ...members.map((row, index) => ({ user_id: row.user_id, target_cents: index === 0 ? 800_000 : 600_000 })),
        ].map((goal) => ({ ...goal, done_cents: doneBy(goal.user_id as string | null) })),
      },
    };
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
    return {
      data: rows.map((window) => {
        const inRange = (value: unknown) => {
          if (!value) return false;
          const day = brazilDay(value);
          return day >= window.starts_on && day <= window.ends_on;
        };
        return {
          ...window,
          retail_cents: sum(
            mine("store_retail_sales")
              .filter((row) => inRange(row.paid_at))
              .map((row) => Number(row.total_cents)),
          ),
          payout_cents: sum(
            mine("store_payouts")
              .filter((row) => row.status === "completed" && inRange(row.completed_at))
              .map((row) => Number(row.amount_cents)),
          ),
          paid_cents:
            sum(
              mine("sales")
                .filter((row) => row.entry_status === "paid" && inRange(row.entry_paid_at))
                .map((row) => Number(row.entry_cents)),
            ) +
            sum(
              mine("installments")
                .filter((row) => row.status === "paid" && inRange(row.paid_at))
                .map(paid),
            ) +
            sum(
              mine("agreement_installments")
                .filter((row) => row.status === "paid" && inRange(row.paid_at))
                .map(paid),
            ),
          sales_cents: sum(
            liveSales()
              .filter((row) => inRange(row.created_at))
              .map((row) => Number(row.sale_amount_cents)),
          ),
        };
      }),
    };
  }
  if (name === "store_unit_goals" && scope) {
    const month = String(args.p_month).slice(0, 7);
    const inMonth = (at: unknown) => Boolean(at) && brazilDay(at).slice(0, 7) === month;
    const sales = liveSales().filter((row) => inMonth(row.created_at));
    const decisions = mine("application_decisions").filter(
      (row) => (row.action === "approved" || row.action === "rejected") && inMonth(row.created_at),
    );
    const goal = mine("store_goals").find((row) => row.user_id == null && row.month === args.p_month);
    return {
      data: {
        sales_cents: sum(sales.map((row) => Number(row.sale_amount_cents))),
        target_sales_cents: goal?.target_cents ?? null,
        decided: decisions.length,
        approved: decisions.filter((row) => row.action === "approved").length,
        target_approval_bps: null,
      },
    };
  }
  if (name === "store_cash_forecast" && scope) {
    const from = String(args.p_from),
      to = String(args.p_to);
    const dates = new Map<
      string,
      { day: string; advances_cents: number; fees_cents: number; estimated_cents: number; topups_cents: number; unknown_fees: number }
    >();
    const add = (date: string, kind: "advances_cents" | "fees_cents" | "topups_cents", value: unknown) => {
      if (date < from || date > to) return;
      const row = dates.get(date) ?? { day: date, advances_cents: 0, fees_cents: 0, estimated_cents: 0, topups_cents: 0, unknown_fees: 0 };
      row[kind] += Number(value);
      dates.set(date, row);
    };
    let undated = 0,
      overdue = 0;
    for (const row of mine("store_payouts").filter((row) =>
      ["awaiting_approval", "pending", "processing", "failed"].includes(String(row.status)),
    )) {
      const expected = Date.parse(String(row.approved_at ?? "")) + 86_400_000;
      if (["pending", "processing"].includes(String(row.status)) && expected >= Date.now())
        add(brazilDay(new Date(expected)), "advances_cents", row.amount_cents);
      else undated += Number(row.amount_cents);
    }
    for (const row of mine("store_fees").filter((row) => row.status === "open")) {
      const due = String(row.due_on);
      if (due < today()) overdue += Number(row.amount_cents);
      else add(due, "fees_cents", row.amount_cents);
    }
    for (const row of mine("store_credit_topups").filter(
      (row) => row.status === "open" && row.pix_copy_paste && Date.parse(String(row.charge_expires_at)) > Date.now(),
    ))
      add(brazilDay(row.charge_expires_at), "topups_cents", row.amount_cents);
    return {
      data: {
        can_advances: true,
        can_fees: true,
        can_topups: true,
        undated_advances_cents: undated,
        overdue_fees_cents: overdue,
        days: [...dates.values()].sort((a, b) => a.day.localeCompare(b.day)),
      },
    };
  }
  if (name === "store_cash_register" && scope) return { data: { active: null, rows: [], count: 0, page: 1 } };
  if (name === "store_daily_cash" && scope && args.p_store_id === scope) {
    const day = String(args.p_day ?? today());
    const onDay = (value: unknown) => Boolean(value) && brazilDay(value) === day;
    const total = (rows: Row[], amount: (row: Row) => number) => ({ count: rows.length, amount_cents: sum(rows.map(amount)) });
    const methods = (rows: Row[], key: string, amount: (row: Row) => number) => {
      const groups = new Map<string, Row[]>();
      for (const row of rows) {
        const method = String(row[key] ?? "other");
        groups.set(method, [...(groups.get(method) ?? []), row]);
      }
      return [...groups].map(([method, items]) => ({ method, ...total(items, amount) }));
    };
    const sold = liveSales().filter((row) => onDay(row.created_at));
    const entries = mine("sales").filter((row) => row.entry_status === "paid" && onDay(row.entry_paid_at));
    const installments = mine("installments").filter((row) => row.status === "paid" && onDay(row.paid_at));
    const paidAmount = (row: Row) => Number(row.paid_amount_cents ?? row.amount_cents);
    const sellers = new Map<string, Row[]>();
    const members = memberEmails(scope);
    for (const sale of sold) {
      const id = String(appOf(sale)?.created_by ?? "");
      sellers.set(id, [...(sellers.get(id) ?? []), sale]);
    }
    return {
      data: {
        day,
        sales: { ...total(sold, (row) => Number(row.sale_amount_cents)), entry_cents: sum(sold.map((row) => Number(row.entry_cents))) },
        entries: methods(entries, "entry_paid_method", (row) => Number(row.entry_cents)),
        installments: methods(installments, "paid_method", paidAmount),
        agreement_installments: total(
          mine("agreement_installments").filter((row) => row.status === "paid" && onDay(row.paid_at)),
          paidAmount,
        ),
        cancellations: total(
          mine("sales").filter(
            (row) =>
              row.status === "cancelled" &&
              mine("audit_events").some(
                (event) =>
                  event.event_type === "sale.cancelled" && onDay(event.created_at) && (event.details as Row | null)?.sale_id === row.id,
              ),
          ),
          (row) => Number(row.sale_amount_cents),
        ),
        payouts_created: total(
          mine("store_payouts").filter((row) => row.status !== "cancelled" && onDay(row.created_at)),
          (row) => Number(row.amount_cents),
        ),
        payouts_completed: total(
          mine("store_payouts").filter((row) => row.status === "completed" && onDay(row.completed_at)),
          (row) => Number(row.amount_cents),
        ),
        retail_sales: (() => {
          const retail = mine("store_retail_sales").filter((row) => onDay(row.paid_at));
          return {
            ...total(retail, (row) => Number(row.total_cents)),
            methods: methods(retail, "payment_method", (row) => Number(row.total_cents)),
          };
        })(),
        sellers: [...sellers]
          .map(([id, rows]) => {
            const member = members.find((row) => row.user_id === id);
            return {
              name: String(member?.display_name ?? member?.email ?? "Sem vendedor"),
              ...total(rows, (row) => Number(row.sale_amount_cents)),
            };
          })
          .sort((a, b) => b.amount_cents - a.amount_cents),
      },
    };
  }
  if (name === "store_team_performance" && scope) {
    const from = String(args.p_from ?? "");
    const to = String(args.p_to ?? today());
    const inRange = (iso: unknown) => Boolean(iso) && brazilDay(iso) >= from && brazilDay(iso) <= to;
    const applications = mine("applications").filter((row) => inRange(row.submitted_at));
    const sales = liveSales().filter((row) => inRange(row.created_at));
    return {
      data: memberEmails(scope).map((member) => {
        const sent = applications.filter((row) => row.created_by === member.user_id);
        const sold = sales.filter((sale) => appOf(sale)?.created_by === member.user_id);
        return {
          user_id: member.user_id,
          email: member.email,
          role: member.role,
          applications: sent.length,
          approved: sent.filter((row) => row.status === "approved" || row.status === "sale_completed").length,
          rejected: sent.filter((row) => row.status === "rejected").length,
          sales: sold.length,
          sales_cents: sum(sold.map((row) => Number(row.sale_amount_cents))),
        };
      }),
    };
  }
  if (name === "store_benchmarks" && scope) {
    const day = today();
    const since90 = daysAgoIso(90);
    const decided = mine("applications").filter(
      (row) =>
        row.submitted_at && String(row.submitted_at) >= since90 && ["approved", "sale_completed", "rejected"].includes(String(row.status)),
    );
    const approved = decided.filter((row) => row.status !== "rejected").length;
    const recent = liveSales().filter((row) => String(row.created_at) >= since90);
    const reasons = new Map<string, number>();
    for (const row of mine("application_decisions").filter(
      (item) => item.action === "rejected" && String(item.created_at) >= daysAgoIso(180),
    ))
      reasons.set(String(row.reason), (reasons.get(String(row.reason)) ?? 0) + 1);
    const approvedApps = new Set(
      mine("applications")
        .filter((row) => row.status === "approved")
        .map((row) => row.id),
    );
    const month = `${day.slice(0, 7)}-01`;
    const lastMonth = `${addDays(month, -1).slice(0, 7)}-01`;
    const lastMonthSameDay = `${lastMonth.slice(0, 8)}${day.slice(8)}`;
    const soldBetween = (start: string, end: string) =>
      sum(
        liveSales()
          .filter((row) => brazilDay(row.created_at) >= start && brazilDay(row.created_at) <= end)
          .map((row) => Number(row.sale_amount_cents)),
      );
    const open = mine("installments").filter((row) => isOpen(row) && !row.agreement_id && String(row.due_on) >= day);
    const receivable = (months: number) => sum(open.filter((row) => String(row.due_on) <= monthEnd(months)).map(storeShare));
    return {
      data: {
        segment: "Eletro e móveis",
        store_ticket_cents: recent.length ? Math.round(sum(recent.map((row) => Number(row.sale_amount_cents))) / recent.length) : 0,
        segment_ticket_cents: 142_000,
        store_approval: decided.length ? approved / decided.length : null,
        segment_approval: 0.68,
        refusal_reasons: [...reasons.entries()].map(([reason, count]) => ({ reason, count })),
        approvals_expiring: mine("application_decisions").filter(
          (row) =>
            row.action === "approved" &&
            approvedApps.has(row.application_id) &&
            String(row.valid_until) >= day &&
            String(row.valid_until) <= addDays(day, 3),
        ).length,
        month_to_date_cents: soldBetween(month, day),
        last_month_same_day_cents: soldBetween(lastMonth, lastMonthSameDay),
        receivable_30: receivable(1),
        receivable_60: receivable(2),
        receivable_90: receivable(3),
      },
    };
  }
  if (name === "store_receivables_calendar" && scope) {
    const day = today();
    const items = [
      ...mine("installments")
        .filter((row) => isOpen(row) && !row.agreement_id)
        .map((row) => ({ due_on: String(row.due_on), cents: storeShare(row) })),
      ...mine("agreements")
        .filter((row) => row.status === "active")
        .flatMap((agreement) => {
          const open = mine("agreement_installments").filter((row) => row.agreement_id === agreement.id && row.status === "open");
          return open.map((row) => ({
            due_on: String(row.due_on),
            cents: Math.round(Number(agreement.store_share_cents) / Math.max(open.length, 1)),
          }));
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
    return {
      data: {
        current: {
          open_cents: original?.open_cents ?? 0,
          overdue_cents: original?.overdue_cents ?? 0,
          late_customers: original?.late_customers ?? 0,
        },
        months: Array.from({ length: 12 }, (_, offset) => ({
          month: new Date(Date.UTC(year, month - 1 - offset, 1)).toISOString().slice(0, 10),
          captured_at: null,
          open_cents: null,
          overdue_cents: null,
          late_customers: null,
        })),
      },
    };
  }
  if ((name === "store_portfolio_health" || name === "store_sales_report") && scope) {
    const days = [30, 90, 180].includes(Number(args.p_days)) ? Number(args.p_days) : 30;
    const day = today();
    const report = name === "store_sales_report";
    const first = String(args.p_from ?? ""),
      last = String(args.p_to ?? "");
    const length = report ? Math.round((Date.parse(last) - Date.parse(first)) / 86_400_000) + 1 : 0;
    const applications = mine("applications");
    const decisions = mine("application_decisions");
    const saleDay = (at: unknown) => (at ? brazilDay(at) : "");
    const period = (offset: number) => {
      const start = daysAgoIso(days * (offset + 1));
      const end = daysAgoIso(days * offset);
      const beginDay = report && offset ? addDays(first, -length) : first;
      const endDay = report && offset ? addDays(first, -1) : last;
      const within = (iso: unknown) =>
        report ? saleDay(iso) >= beginDay && saleDay(iso) <= endDay : Boolean(iso) && String(iso) >= start && String(iso) < end;
      const sent = applications.filter((row) => within(row.submitted_at));
      const minutes = sent.flatMap((app) => {
        const first = decisions
          .filter((row) => row.application_id === app.id)
          .map((row) => String(row.created_at))
          .sort()[0];
        return first && (!report || first >= String(app.submitted_at))
          ? [(Date.parse(first) - Date.parse(String(app.submitted_at))) / 60_000]
          : [];
      });
      const sold = liveSales().filter((row) => within(row.created_at));
      return {
        offset,
        submitted: sent.length,
        approved: sent.filter((row) => row.status === "approved" || row.status === "sale_completed" || (report && row.status === "expired"))
          .length,
        rejected: sent.filter((row) => row.status === "rejected").length,
        sales: sold.length,
        sales_cents: sum(sold.map((row) => Number(row.sale_amount_cents))),
        avg_minutes: minutes.length ? Math.round(sum(minutes) / minutes.length) : null,
      };
    };
    if (report) {
      const inPeriod = (at: unknown) => saleDay(at) >= first && saleDay(at) <= last;
      const credit = liveSales().filter((row) => inPeriod(row.created_at));
      const retail = mine("store_retail_sales").filter((row) => inPeriod(row.paid_at));
      const sent = applications.filter((row) => inPeriod(row.submitted_at));
      const forms = mine("pre_applications").filter((row) => inPeriod(row.created_at));
      const segment = String(table("stores").find((row) => row.id === scope)?.segment ?? "Sem segmento");
      const sellers = new Map(
        memberEmails(scope).map((member) => [member.user_id, String(member.display_name ?? "Sem vendedor identificado")]),
      );
      const retailIds = new Set(retail.map((row) => row.id));
      const groups = new Map<string, { dimension: string; channel: string; label: string; quantity: number; amount_cents: number }>();
      const add = (dimension: string, channel: string, label: string, quantity: number, value: number) => {
        const key = JSON.stringify([dimension, channel, label]);
        const group = groups.get(key) ?? { dimension, channel, label, quantity: 0, amount_cents: 0 };
        group.quantity += quantity;
        group.amount_cents += value;
        groups.set(key, group);
      };
      const countBy = (key: (row: Row) => number) =>
        sent.reduce<Record<number, number>>((totals, row) => {
          const value = key(row);
          totals[value] = (totals[value] ?? 0) + 1;
          return totals;
        }, {});
      const current = period(0);
      const retailCents = sum(retail.map((row) => Number(row.total_cents)));
      add("segment", "credit", segment, current.sales, current.sales_cents);
      add("segment", "retail", segment, retail.length, retailCents);
      for (const row of credit) {
        const app = appOf(row);
        add(
          "product",
          "credit",
          String(app?.sale_description ?? "")
            .trim()
            .toLocaleLowerCase("pt-BR") || "Sem descrição",
          1,
          Number(row.sale_amount_cents),
        );
        if (networkAdmin)
          add("seller", "credit", sellers.get(app?.created_by) ?? "Sem vendedor identificado", 1, Number(row.sale_amount_cents));
      }
      if (networkAdmin)
        for (const row of retail)
          add("seller", "retail", sellers.get(row.sold_by) ?? "Sem vendedor identificado", 1, Number(row.total_cents));
      for (const item of mine("store_retail_sale_items").filter((item) => retailIds.has(item.sale_id)))
        add("product", "retail", String(item.product_name), Number(item.quantity), Number(item.total_cents));
      const commission = sum(credit.map((row) => Number(row.commission_cents ?? 0)));
      const fees = sum(
        mine("store_fees")
          .filter(
            (row) =>
              row.kind === "monthly" &&
              ["open", "paid"].includes(String(row.status)) &&
              String(row.reference_month) >= first &&
              String(row.reference_month) <= last,
          )
          .map((row) => Number(row.amount_cents)),
      );
      const consultations = sum(
        mine("bureau_consultations")
          .filter((row) => row.source === "store" && !row.sandbox && inPeriod(row.finished_at))
          .map((row) => Number(row.charged_cents ?? 0) - Number(row.refunded_cents ?? 0)),
      );
      return {
        data: {
          periods: [current, period(1)],
          groups: [...groups.values()].sort((a, b) => a.label.localeCompare(b.label, "pt-BR")),
          financial_result: {
            credit_cents: current.sales_cents,
            retail_cents: retailCents,
            commission_cents: commission,
            fee_cents: fees,
            consultation_cents: consultations,
            result_cents: current.sales_cents + retailCents - commission - fees - consultations,
          },
          insights: {
            forms: forms.length,
            forms_converted: forms.filter((form) =>
              sent.some(
                (row) =>
                  String(row.submitted_at) >= String(form.created_at) &&
                  table("customers").find((customer) => customer.id === row.customer_id)?.cpf === form.cpf,
              ),
            ).length,
            submitted: sent.length,
            sales: current.sales,
            avg_ticket_cents: current.sales ? Math.round(current.sales_cents / current.sales) : 0,
            avg_installments: current.sales
              ? Math.round((sum(credit.map((row) => Number(row.installment_count ?? 0))) * 10) / current.sales) / 10
              : 0,
            by_hour: countBy((row) => brazilHour(row.submitted_at)),
            by_weekday: countBy((row) => new Date(`${saleDay(row.submitted_at)}T12:00:00Z`).getUTCDay()),
          },
        },
      };
    }
    const open = mine("installments").filter(isOpen);
    const overdue = open.filter((row) => String(row.due_on) < day);
    const lateCustomers = new Set(overdue.map((row) => appOf(table("sales").find((sale) => sale.id === row.sale_id) ?? {})?.customer_id));
    return {
      data: {
        days,
        open_cents: cents(open),
        overdue_cents: cents(overdue),
        late_customers: lateCustomers.size,
        periods: [period(0), period(1)],
      },
    };
  }
  if ((name === "store_repurchase_candidates" || name === "store_repurchase_list") && scope) {
    const day = today();
    const byCustomer = new Map<unknown, Row[]>();
    for (const sale of mine("sales").filter((row) => row.status === "active")) {
      const customerId = appOf(sale)?.customer_id;
      byCustomer.set(customerId, [...(byCustomer.get(customerId) ?? []), sale]);
    }
    return {
      data: [...byCustomer.entries()].flatMap(([customerId, sales]) => {
        const items = mine("installments").filter((row) => sales.some((sale) => sale.id === row.sale_id) && row.status !== "cancelled");
        const paid = items.filter((row) => row.status === "paid").length;
        const late = items.some((row) => isOpen(row) && !row.agreement_id && String(row.due_on) < day);
        const customer = table("customers").find((row) => row.id === customerId);
        if (late || !customer || paid * 2 < items.length) return [];
        return [
          {
            customer_id: customerId,
            full_name: customer.full_name,
            phone: customer.phone,
            purchases: sales.length,
            paid,
            total: items.length,
            open_cents: cents(items.filter(isOpen)),
            last_sale_at: sales
              .map((row) => String(row.created_at))
              .sort()
              .at(-1),
            ...(name === "store_repurchase_list" ? { contacted_at: null } : {}),
          },
        ];
      }),
    };
  }
  return undefined;
}
