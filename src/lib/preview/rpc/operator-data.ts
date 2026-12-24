// Part of the preview RPC emulation (see ../rpc.ts).
import "server-only";
import { usableCustomerEmail } from "@/lib/customer/email";
import { PREVIEW_OPERATOR_ID } from "@/lib/preview/fixtures";
import {
  OPERATOR_NAME,
  Row,
  addDays,
  applicationOf,
  brazilDay,
  cents,
  cents100,
  closingFor,
  customerOf,
  daysAgoIso,
  daysBetween,
  digitsOf,
  isOpen,
  lateDays,
  lower,
  monthKeys,
  monthOf,
  openInstallments,
  pageOf,
  realStores,
  storeNameOf,
  sum,
  table,
  today,
} from "./shared";

/** Monthly commitment factor of a payment frequency, to compare installments with a monthly income. */
export const monthlyFactor = (frequency: unknown) => (frequency === "weekly" ? 52 / 12 : frequency === "fortnightly" ? 26 / 12 : 1);

export function operatorData(name: string, args: Record<string, unknown>): unknown {
  const day = today();
  switch (name) {
    case "operator_inbox_messages": {
      const last = new Map<unknown, Row>();
      for (const message of [...table("application_messages")].sort((a, b) => String(a.created_at).localeCompare(String(b.created_at))))
        last.set(message.application_id, message);
      return [...last.values()]
        .filter((message) => message.author_side === "store")
        .map((message) => {
          const app = applicationOf(message.application_id);
          return {
            application_id: message.application_id,
            protocol: app?.protocol,
            store_name: storeNameOf(app?.store_id),
            body: message.body,
            created_at: message.created_at,
          };
        })
        .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
    }
    case "operator_reconciliation":
      return [];
    case "list_contract_identity_reviews":
      return [];
    case "operator_task_queue":
    case "operator_task_queue_case": {
      const status = String(args.p_status ?? "open"),
        scopeName = String(args.p_scope ?? "responsible"),
        priority = String(args.p_priority ?? ""),
        query = lower(args.p_query),
        nowIso = new Date().toISOString();
      const caseId = name === "operator_task_queue_case" ? args.p_protocol_id : null;
      const rank: Record<string, number> = { high: 0, normal: 1, low: 2 };
      const tasks = table("operator_tasks")
        .filter((row) => {
          const mine = (row.assignee_id ?? row.created_by) === PREVIEW_OPERATOR_ID,
            created = row.created_by === PREVIEW_OPERATOR_ID,
            done = Boolean(row.done_at),
            due = String(row.due_at);
          return (
            (scopeName === "created" ? created : scopeName === "participating" ? mine || created : mine) &&
            (caseId === null || row.customer_request_id === caseId || row.aftersale_event_id === caseId) &&
            (status === "done"
              ? done
              : !done &&
                (status !== "overdue" || due < nowIso) &&
                (status !== "today" || brazilDay(due) === day) &&
                (status !== "upcoming" || brazilDay(due) > day)) &&
            (!priority || (row.priority ?? "normal") === priority) &&
            (!query || lower(row.title).includes(query))
          );
        })
        .sort(
          (a, b) =>
            rank[String(a.priority ?? "normal")] - rank[String(b.priority ?? "normal")] || String(a.due_at).localeCompare(String(b.due_at)),
        );
      return {
        count: tasks.length,
        operators: [{ id: PREVIEW_OPERATOR_ID, name: OPERATOR_NAME }],
        items: pageOf(tasks, args.p_page, 25).map((row) => ({
          id: row.id,
          title: row.title,
          due_at: row.due_at,
          priority: row.priority ?? "normal",
          assignee_id: row.assignee_id ?? null,
          created_by: row.created_by,
          updated_at: row.updated_at ?? row.due_at,
          done_at: row.done_at ?? null,
          overdue: !row.done_at && String(row.due_at) < nowIso,
          application_id: row.application_id ?? null,
          responsible_name: OPERATOR_NAME,
          creator_name: OPERATOR_NAME,
          customer_request_id: row.customer_request_id ?? null,
          aftersale_event_id: row.aftersale_event_id ?? null,
        })),
      };
    }
    case "payout_status_summary": {
      const payouts = table("store_payouts");
      return [...new Set(payouts.map((row) => String(row.status)))].map((status) => {
        const items = payouts.filter((row) => row.status === status);
        return { status, item_count: items.length, amount_cents: cents(items) };
      });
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
      const waiting = table("store_payouts")
        .filter((row) => row.source === "advance" && row.status === "awaiting_approval")
        .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)) || String(a.id).localeCompare(String(b.id)));
      const page = Math.min(Math.max(1, Math.floor(Number(args.p_page) || 1)), Math.max(1, Math.ceil(waiting.length / size)));
      const total = (key: string) => waiting.reduce((sum, row) => sum + Number(row[key] ?? 0), 0);
      return {
        page,
        count: waiting.length,
        amount_cents: total("amount_cents"),
        gross_cents: total("gross_cents"),
        commission_cents: total("commission_cents"),
        oldest_at: waiting[0]?.created_at ?? null,
        rows: waiting.slice((page - 1) * size, page * size).map((row) => {
          const store = table("stores").find((item) => item.id === row.store_id);
          return {
            id: row.id,
            store_id: row.store_id,
            sale_id: row.sale_id,
            amount_cents: row.amount_cents,
            gross_cents: row.gross_cents,
            commission_cents: row.commission_cents,
            created_at: row.created_at,
            store_name: store?.name ?? null,
            payout_method: store?.payout_method ?? null,
            application_id: table("sales").find((sale) => sale.id === row.sale_id)?.application_id ?? null,
          };
        }),
      };
    }
    case "payout_monthly": {
      const done = table("store_payouts").filter((row) => row.status === "completed" && row.completed_at);
      return monthKeys(Math.min(Math.max(Number(args.p_months) || 12, 1), 36)).map((month) => {
        const items = done.filter((row) => monthOf(row.completed_at) === month);
        return { month: `${month}-01`, completed_cents: cents(items), payouts: items.length };
      });
    }
    case "operator_completed_payout_totals": {
      const from = String(args.p_from ?? "");
      const to = String(args.p_to ?? "");
      const items = table("store_payouts").filter(
        (row) => row.status === "completed" && Boolean(row.completed_at) && String(row.completed_at) >= from && String(row.completed_at) < to,
      );
      return [{ amount_cents: cents(items), commission_cents: sum(items.map((row) => Number(row.commission_cents ?? 0))) }];
    }
    case "bureau_period_summary": {
      const items = table("bureau_consultations").filter(
        (row) =>
          String(row.created_at) >= String(args.p_from) && String(row.created_at) < String(args.p_to) && row.status !== "processando",
      );
      const bySource = (source: string) => items.filter((row) => row.source === source);
      return [
        {
          store_count: bySource("store").length,
          charged_cents: sum(bySource("store").map((row) => Number(row.charged_cents) - Number(row.refunded_cents))),
          store_cost_cents: sum(bySource("store").map((row) => Number(row.provider_cost_cents ?? 0))),
          operator_count: bySource("operator").length,
          operator_cost_cents: sum(bySource("operator").map((row) => Number(row.provider_cost_cents ?? 0))),
        },
      ];
    }
    case "get_bureau_consultation_result": {
      return table("bureau_consultations").find((row) => row.id === args.p_consultation_id)?.results ?? null;
    }
    case "collection_queue_today": {
      return table("sales")
        .filter(
          (sale) =>
            sale.status === "active" &&
            !table("agreements").some((agreement) => agreement.sale_id === sale.id && agreement.status === "active"),
        )
        .flatMap((sale) => {
          const late = table("installments").filter(
            (row) => row.sale_id === sale.id && isOpen(row) && !row.agreement_id && String(row.due_on) < day,
          );
          const customer = customerOf(applicationOf(sale.application_id)?.customer_id);
          if (!late.length || !customer) return [];
          const days = Math.max(...late.map(lateDays));
          return [
            {
              sale_id: sale.id,
              application_id: sale.application_id,
              store_name: storeNameOf(sale.store_id),
              customer_name: customer.full_name,
              phone: customer.phone,
              overdue_cents: cents(late),
              overdue_count: late.length,
              max_days_late: days,
              last_contact_at: null,
              promised_on: null,
              broken_promise: false,
              priority: 300 + Math.min(days, 120) * 3,
            },
          ];
        })
        .sort((a, b) => b.priority - a.priority || b.overdue_cents - a.overdue_cents);
    }
    case "stores_health": {
      const days = Math.min(Math.max(Number(args.p_days) || 30, 7), 365),
        start = daysAgoIso(days),
        before = daysAgoIso(2 * days);
      return realStores()
        .map((store) => {
          const sales = table("sales").filter((row) => row.store_id === store.id && row.status !== "cancelled");
          const now = sales.filter((row) => String(row.created_at) >= start),
            previous = sales.filter((row) => String(row.created_at) >= before && String(row.created_at) < start);
          const apps = table("applications").filter(
            (row) => row.store_id === store.id && row.submitted_at && String(row.submitted_at) >= start,
          );
          const open = openInstallments().filter((row) => row.store_id === store.id);
          const then = table("installments").filter(
            (row) =>
              row.store_id === store.id &&
              !row.agreement_id &&
              row.status !== "cancelled" &&
              sales.some((sale) => sale.id === row.sale_id && String(sale.created_at) < start) &&
              (row.status !== "paid" || String(row.paid_at) > start),
          );
          return {
            store_id: store.id,
            name: store.name,
            segment: store.segment ?? null,
            sales_now: now.length,
            sales_cents_now: sum(now.map((row) => Number(row.sale_amount_cents))),
            sales_before: previous.length,
            sales_cents_before: sum(previous.map((row) => Number(row.sale_amount_cents))),
            approved: apps.filter((row) => row.status === "approved" || row.status === "sale_completed").length,
            rejected: apps.filter((row) => row.status === "rejected").length,
            open_cents: cents(open),
            overdue_cents: cents(open.filter((row) => String(row.due_on) < day)),
            overdue_before_ratio:
              cents(then) > 0
                ? Math.round((cents(then.filter((row) => String(row.due_on) < addDays(day, -days))) / cents(then)) * 10_000) / 10_000
                : null,
          };
        })
        .sort((a, b) => b.overdue_cents - a.overdue_cents || b.sales_cents_now - a.sales_cents_now);
    }
    case "operator_store_goals": {
      // One fictitious monthly goal, for the first store (same goal the store panel shows).
      const store = realStores()[0],
        month = `${day.slice(0, 7)}-01`;
      return store
        ? [
            {
              store_id: store.id,
              target_cents: 1_500_000,
              sold_cents: sum(
                table("sales")
                  .filter((row) => row.store_id === store.id && row.status !== "cancelled" && brazilDay(row.created_at) >= month)
                  .map((row) => Number(row.sale_amount_cents)),
              ),
            },
          ]
        : [];
    }
    case "analyst_stats": {
      const decisions = table("application_decisions"),
        reasons = new Map<string, number>();
      for (const row of decisions.filter(
        (item) => item.action === "rejected" && item.reason && String(item.created_at) >= daysAgoIso(90),
      )) {
        const reason = String(row.reason).trim().slice(0, 80);
        reasons.set(reason, (reasons.get(reason) ?? 0) + 1);
      }
      return {
        today: decisions.filter((row) => brazilDay(row.created_at) === day).length,
        week: decisions.filter((row) => String(row.created_at) >= daysAgoIso(7)).length,
        avg_minutes_week: null,
        refusal_reasons: [...reasons]
          .sort((a, b) => b[1] - a[1])
          .slice(0, 8)
          .map(([reason, count]) => ({ reason, count })),
      };
    }
    case "collection_recovery":
      return { contacted_sales: 0, recovered_sales: 0, recovered_cents: 0, by_channel: {} };
    case "risk_concentration": {
      const open = openInstallments(),
        total = cents(open);
      return realStores()
        .map((store) => ({ store_id: store.id, name: store.name, open_cents: cents(open.filter((row) => row.store_id === store.id)) }))
        .filter((row) => row.open_cents > 0)
        .sort((a, b) => b.open_cents - a.open_cents)
        .slice(0, 20)
        .map((row) => ({ ...row, share: Math.round((row.open_cents / total) * 10_000) / 10_000 }));
    }
    case "sales_since_summary": {
      const storeId = typeof args.p_store_id === "string" ? args.p_store_id : null;
      const rows = table("sales").filter(
        (row) => row.status !== "cancelled" && String(row.created_at) >= String(args.p_since) && (!storeId || row.store_id === storeId),
      );
      return [{ sale_count: rows.length, amount_cents: sum(rows.map((row) => Number(row.sale_amount_cents))) }];
    }
    case "vintage_report":
    case "vintage_installment_defaults": {
      const storeId = typeof args.p_store_id === "string" ? args.p_store_id : null,
        since = daysAgoIso(548);
      const details = name === "vintage_installment_defaults";
      const apps = new Map(table("applications").map((app) => [app.id, app]));
      const items = table("installments").flatMap((row) => {
        const sale = table("sales").find((item) => item.id === row.sale_id);
        if (!sale || sale.status === "cancelled" || (storeId && sale.store_id !== storeId) || String(sale.created_at) <= since) return [];
        if (
          (args.p_segment && table("stores").find((store) => store.id === sale.store_id)?.segment !== args.p_segment) ||
          (args.p_agent_id && apps.get(sale.application_id)?.field_agent_id !== args.p_agent_id)
        )
          return [];
        const paid = row.status === "paid";
        const late =
          paid && row.paid_at
            ? daysBetween(brazilDay(row.paid_at), String(row.due_on))
            : paid || row.status === "cancelled"
              ? 0
              : lateDays(row);
        const number = Number(row.installment_number);
        const matured =
          details && (number === 1 || number === 2) && String(row.due_on) < day && (row.status !== "cancelled" || row.agreement_id);
        const result = !matured ? null : row.agreement_id || paid !== Boolean(row.paid_at) ? "unverified" : late > 0 ? "late" : "on_time";
        return [{ month: monthOf(sale.created_at), sale: sale.id, cents: Number(row.amount_cents), paid, late, number, result }];
      });
      return [...new Set(items.map((item) => item.month))]
        .sort()
        .reverse()
        .map((month) => {
          const rows = items.filter((item) => item.month === month),
            from = (min: number) => sum(rows.filter((item) => item.late >= min).map((item) => item.cents));
          const summary = (number: number, result: string) => rows.filter((row) => row.number === number && row.result === result).length;
          return {
            month: `${month}-01`,
            sales: new Set(rows.map((item) => item.sale)).size,
            financed_cents: sum(rows.map((item) => item.cents)),
            late30_cents: from(30),
            late60_cents: from(60),
            late90_cents: from(90),
            paid_cents: sum(rows.filter((item) => item.paid).map((item) => item.cents)),
            ...(details
              ? {
                  first_observed: summary(1, "on_time") + summary(1, "late"),
                  first_late: summary(1, "late"),
                  first_unverified: summary(1, "unverified"),
                  second_observed: summary(2, "on_time") + summary(2, "late"),
                  second_late: summary(2, "late"),
                  second_unverified: summary(2, "unverified"),
                }
              : {}),
          };
        });
    }
    case "commercial_funnel": {
      // Quotations and interests have no source rows in this dataset; approvals and sales come from the fictitious ones.
      const from = String(args.p_from ?? ""),
        until = String(args.p_until ?? day),
        storeId = typeof args.p_store === "string" ? args.p_store : null;
      const inRange = (iso: unknown) => brazilDay(iso) >= from && brazilDay(iso) <= until,
        inStore = (row: Row) => !storeId || row.store_id === storeId;
      const sales = table("sales").filter((row) => row.status !== "cancelled" && inRange(row.created_at) && inStore(row));
      return {
        interests: 0,
        quotes: 0,
        proposals: table("applications").filter((row) => inRange(row.created_at) && inStore(row)).length,
        approved: table("application_decisions").filter((row) => row.action === "approved" && inRange(row.created_at) && inStore(row))
          .length,
        sales: sales.length,
        sales_cents: sum(sales.map((row) => Number(row.sale_amount_cents))),
        cohort: { interests: 0, quotes: 0, proposals: 0, approved: 0, sales: 0 },
      };
    }
    case "monthly_closing":
      return closingFor(String(args.p_month));
    case "monthly_closing_by_store": {
      const closing = closingFor(String(args.p_month)),
        shares = [0.6, 0.3, 0.1];
      return realStores().map((store, index) => {
        const share = shares[index] ?? 0.05,
          received = cents100((closing.installments_cents + closing.entries_cents + closing.agreements_cents) * share),
          payouts = cents100(closing.payouts_generated_cents * share),
          fees = cents100(closing.fees_cents * share);
        return {
          store_id: store.id,
          name: store.name,
          received_cents: received,
          payouts_cents: payouts,
          commission_cents: cents100(closing.commission_cents * share),
          fees_cents: fees,
          result_cents: received - payouts + fees,
        };
      });
    }
    case "operator_cash_forecast": {
      const [year, month] = day.split("-").map(Number),
        open = openInstallments().filter((row) => String(row.due_on) >= day);
      return Array.from({ length: 12 }, (_, index) => {
        const first = new Date(Date.UTC(year, month - 1 + index, 1)).toISOString().slice(0, 10),
          key = first.slice(0, 7);
        return {
          month: first,
          installments_cents: cents(open.filter((row) => String(row.due_on).slice(0, 7) === key)),
          agreements_cents: cents(
            table("agreement_installments").filter(
              (row) => row.status === "open" && String(row.due_on) >= day && String(row.due_on).slice(0, 7) === key,
            ),
          ),
          overdue_cents: index === 0 ? cents(openInstallments().filter((row) => String(row.due_on) < day)) : 0,
        };
      });
    }
    case "write_off_summary": {
      const off = table("installments").filter((row) => row.written_off_at),
        within = (iso: unknown) => Boolean(iso) && brazilDay(iso) >= String(args.p_from) && brazilDay(iso) <= String(args.p_to);
      const written = off.filter((row) => within(row.written_off_at)),
        recovered = off.filter((row) => row.status === "paid" && within(row.paid_at));
      return [
        {
          written_off_count: written.length,
          written_off_cents: cents(written),
          open_cents: cents(off.filter(isOpen)),
          recovered_count: recovered.length,
          recovered_cents: cents(recovered),
        },
      ];
    }
    case "operator_treasury_summary": {
      // Provider (Asaas) receipts and fees exist only in production: the preview never simulates them.
      const month = String(args.p_month).slice(0, 10),
        expenses = (status: string) => cents(table("operator_expenses").filter((row) => row.competence === month && row.status === status));
      return {
        received_cents: 0,
        net_cents: 0,
        receipt_fees_cents: 0,
        transfer_fees_cents: 0,
        fees_cents: 0,
        pending_operations: 0,
        pending_transfers: 0,
        charges_cents: 0,
        committed_payouts_cents: cents(
          table("store_payouts").filter((row) => ["pending", "processing", "failed"].includes(String(row.status))),
        ),
        expenses_paid_cents: expenses("paid"),
        expenses_planned_cents: expenses("planned"),
      };
    }
    case "operator_field_summary":
      return []; // no street team in this dataset
    case "operator_referrals":
      return { counts: {}, total: 0, rows: [] };
    case "operator_preapproval_list":
      return []; // no credit offers in this dataset
    case "operator_search_customers": {
      const query = lower(args.p_search),
        digits = digitsOf(args.p_search);
      if (query.length < 2) return [];
      return table("customers")
        .filter(
          (row) =>
            lower(row.full_name).includes(query) ||
            (digits.length >= 3 && (digitsOf(row.cpf).includes(digits) || digitsOf(row.phone).includes(digits))),
        )
        .sort((a, b) => String(a.full_name).localeCompare(String(b.full_name), "pt-BR"))
        .slice(0, 30)
        .map(({ id, store_id, full_name, cpf, phone }) => ({ id, store_id, full_name, cpf, phone }));
    }
    case "operator_finance_customer": {
      const customer = table("customers").find((row) => row.id === args.p_customer_id);
      if (!customer) return null;
      const group = table("customers").filter((row) => row.cpf === customer.cpf);
      return {
        name: customer.full_name,
        cpf: `***.***.***-${digitsOf(customer.cpf).slice(-2)}`,
        phone: customer.phone,
        customer_ids: group.map((row) => row.id),
        store_ids: [...new Set(group.map((row) => row.store_id))],
      };
    }
    case "operator_customer_list": {
      const query = lower(args.p_search),
        digits = digitsOf(args.p_search),
        filter = String(args.p_filter ?? "");
      const byCpf = new Map<string, Row[]>();
      // Like the database: with p_store_id only that store's records (and so its sales) count.
      const storeId = args.p_store_id ? String(args.p_store_id) : "";
      for (const customer of table("customers").filter((row) => !storeId || row.store_id === storeId))
        byCpf.set(String(customer.cpf), [...(byCpf.get(String(customer.cpf)) ?? []), customer]);
      const people = [...byCpf]
        .flatMap(([cpf, list]) => {
          const latest = [...list].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))[0];
          if (
            query &&
            !lower(latest.full_name).includes(query) &&
            !(digits.length >= 3 && (cpf.includes(digits) || digitsOf(latest.phone).includes(digits)))
          )
            return [];
          const apps = table("applications").filter(
            (app) => app.status === "sale_completed" && list.some((customer) => customer.id === app.customer_id),
          );
          const sales = table("sales").filter(
            (sale) => ["active", "paid"].includes(String(sale.status)) && apps.some((app) => app.id === sale.application_id),
          );
          const items = table("installments").filter((row) => sales.some((sale) => sale.id === row.sale_id)),
            open = items.filter(isOpen);
          const row = {
            cpf,
            name: latest.full_name,
            phone: latest.phone,
            city: [latest.city, latest.state].filter(Boolean).join("/"),
            birth_date: latest.birth_date ?? null,
            store_ids: [...new Set(list.map((customer) => customer.store_id))],
            purchases: sales.filter((sale) => sale.status === "active").length,
            paid_off: sales.filter((sale) => sale.status === "paid").length,
            on_time: items.filter((item) => item.status === "paid" && brazilDay(item.paid_at) <= String(item.due_on)).length,
            open_cents: cents(open),
            overdue_cents: cents(open.filter((item) => String(item.due_on) < day)),
          };
          const keep =
            filter === "ativos"
              ? row.open_cents > 0
              : filter === "atraso"
                ? row.overdue_cents > 0
                : filter === "aniversariantes"
                  ? String(row.birth_date).slice(5, 7) === day.slice(5, 7)
                  : filter === "bons"
                    ? row.overdue_cents === 0 && (row.paid_off >= 1 || row.on_time >= 3)
                    : true;
          return keep ? [row] : [];
        })
        .sort(
          (a, b) =>
            (filter === "aniversariantes" ? String(a.birth_date).slice(8).localeCompare(String(b.birth_date).slice(8)) : 0) ||
            String(a.name).localeCompare(String(b.name), "pt-BR"),
        );
      const offset = Math.max(0, Number(args.p_offset) || 0);
      return { total: people.length, rows: people.slice(offset, offset + Math.min(Math.max(Number(args.p_limit) || 50, 1), 50_000)) };
    }
    case "operator_similar_customers": {
      const groups = new Map<string, { reason: string; match_key: string; customers: Row[] }>();
      const add = (reason: string, key: string, customer: Row) => {
        const id = `${reason}|${key}`,
          group = groups.get(id) ?? { reason, match_key: key, customers: [] };
        groups.set(id, {
          ...group,
          customers: [
            ...group.customers,
            { id: customer.id, cpf: customer.cpf, full_name: customer.full_name, store_name: storeNameOf(customer.store_id) },
          ],
        });
      };
      for (const customer of table("customers")) {
        add("telefone", String(customer.phone), customer);
        if (customer.birth_date) add("nome", `${customer.full_name} · ${customer.birth_date}`, customer);
      }
      return [...groups.values()].filter((group) => new Set(group.customers.map((customer) => customer.cpf)).size > 1);
    }
    case "operator_invalid_contacts": {
      return table("customers")
        .flatMap((customer) => {
          const phone = digitsOf(customer.phone),
            email = typeof customer.email === "string" ? customer.email : null;
          const problems = [
            phone.length < 10 || phone.length > 11 ? "telefone" : null,
            phone.length === 11 && phone[2] !== "9" ? "celular" : null,
            !usableCustomerEmail(email) ? "email" : null,
          ].filter(Boolean);
          return problems.length
            ? [
                {
                  customer_id: customer.id,
                  cpf: customer.cpf,
                  full_name: customer.full_name,
                  phone: customer.phone,
                  email,
                  store_name: storeNameOf(customer.store_id),
                  problems,
                },
              ]
            : [];
        })
        .sort((a, b) => String(a.full_name).localeCompare(String(b.full_name), "pt-BR"))
        .slice(0, 500);
    }
    case "case_followup_aftersales":
    case "case_followup_history":
      return { items: [], count: 0 }; // no aftersale events in this dataset
    case "system_health": {
      const day = today();
      const check = (key: string, total: number) => ({ check_key: key, item_count: total });
      return [
        check("payouts_failed", table("store_payouts").filter((row) => row.status === "failed").length),
        check("payouts_stuck", 0),
        check("payout_events_unmatched", 0),
        check("notifications_failed", table("notification_jobs").filter((row) => row.status === "failed").length),
        check("notifications_stuck", 0),
        check(
          "notifications_pending",
          table("notification_jobs").filter(
            (row) => row.status === "sending" || (row.status === "scheduled" && String(row.scheduled_on) <= day),
          ).length,
        ),
        check("payouts_pending", table("store_payouts").filter((row) => row.status === "pending" || row.status === "processing").length),
        check("asaas_webhooks_pending", 0),
        check("boleto_issuance_pending", 0),
        check("bureau_pending", 0),
        check("payments_review", 0),
        check("payments_unknown_charge", 0),
        check("payments_duplicate", 0),
        check("stores_blocked", 0),
      ];
    }
    case "operator_alert_phones":
      return "";
    case "user_recent_sessions":
      return [
        {
          created_at: daysAgoIso(0.2),
          refreshed_at: daysAgoIso(0.05),
          ip: "203.0.113.10",
          user_agent: "Mozilla/5.0 Chrome/120.0 Safari/537.36",
        },
      ];
    case "application_income_commitment": {
      const app = applicationOf(args.p_application_id),
        customer = customerOf(app?.customer_id);
      if (!app || !customer) return null;
      const proposed = Math.round(Number(app.proposed_installment_cents) * monthlyFactor(app.proposed_payment_frequency));
      const others = table("sales").filter(
        (sale) =>
          sale.status === "active" &&
          sale.application_id !== app.id &&
          customerOf(applicationOf(sale.application_id)?.customer_id)?.cpf === customer.cpf &&
          table("installments").some((row) => row.sale_id === sale.id && isOpen(row)),
      );
      const other = Math.round(sum(others.map((sale) => Number(sale.installment_cents) * monthlyFactor(sale.payment_frequency)))),
        income = Number(customer.monthly_income_cents ?? 0);
      return {
        income_cents: income || null,
        proposed_monthly_cents: proposed,
        other_monthly_cents: other,
        other_sales: others.length,
        ratio: income > 0 ? Math.round(((proposed + other) / income) * 10_000) / 10_000 : null,
      };
    }
    case "application_attention_signals": {
      const commitment = operatorData("application_income_commitment", args) as { ratio: number | null } | null;
      return commitment?.ratio != null && commitment.ratio > 0.3
        ? [{ kind: "commitment", text: `Parcelas somam ${Math.round(commitment.ratio * 100)}% da renda informada.` }]
        : [];
    }
    case "sale_cancellation_preview": {
      const sale = table("sales").find((row) => row.id === args.p_sale_id);
      if (!sale) return null;
      const items = table("installments").filter((row) => row.sale_id === sale.id),
        open = items.filter(isOpen),
        pending = table("store_payouts").filter(
          (row) => row.sale_id === sale.id && ["pending", "processing", "failed"].includes(String(row.status)),
        );
      return {
        status: sale.status,
        open_installments: open.length,
        open_cents: cents(open),
        paid_installments: items.filter((row) => row.status === "paid").length,
        scheduled_reminders: table("notification_jobs").filter(
          (job) => job.status === "scheduled" && open.some((row) => row.id === job.installment_id),
        ).length,
        pending_payouts: pending.length,
        pending_payouts_cents: cents(pending),
        entry_status: sale.entry_status,
        entry_cents: sale.entry_cents,
      };
    }
    case "document_retention_preview":
      return {
        policy: {
          attachment_days: null,
          document_days: null,
          expired_approval_days: null,
          rejected_days: null,
          automatic_enabled: false,
          version: 1,
        },
        eligible_count: 0,
        items: [],
        jobs: [],
      };
    default:
      return undefined;
  }
}
