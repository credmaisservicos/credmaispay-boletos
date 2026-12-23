// Part of the preview RPC emulation (see ../rpc.ts).
import "server-only";

import {
  PreviewRpcContext,
  PreviewRpcResult,
  Row,
  addDays,
  brazilDay,
  brazilHour,
  cents,
  cents100,
  curve,
  daysAgoIso,
  isOpen,
  lateDays,
  monthKeys,
  sum,
  table,
  today,
} from "./shared";
import { operatorData } from "./operator-data";

export function reportsRpc(ctx: PreviewRpcContext): PreviewRpcResult {
  const { name, args, scope, mine, liveSales, appOf } = ctx;
  if (name === "operator_dashboard" && !scope) {
    const day = today();
    const since = typeof args.p_since === "string" ? args.p_since : addDays(day, -30);
    const after = (value: unknown) => typeof value === "string" && value.slice(0, 10) >= since;
    const payouts = table("store_payouts");
    return {
      data: table("stores").map((store) => {
        const mine = (name: string) => table(name).filter((row) => row.store_id === store.id);
        const apps = mine("applications").filter((row) => row.status !== "draft" && after(row.submitted_at ?? row.created_at));
        const decisions = table("application_decisions");
        const reviews = apps.flatMap((app) => {
          const first = decisions
            .filter((d) => d.application_id === app.id)
            .map((d) => String(d.created_at))
            .sort()[0];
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
          store_id: store.id,
          store_name: store.name,
          store_active: store.active,
          applications: apps.length,
          approved: apps.filter((row) => row.status === "approved" || row.status === "sale_completed").length,
          rejected: apps.filter((row) => row.status === "rejected").length,
          cancelled: apps.filter((row) => row.status === "cancelled").length,
          avg_review_minutes: reviews.length ? Math.round((reviews.reduce((a, b) => a + b, 0) / reviews.length) * 10) / 10 : null,
          sales: sales.length,
          sold_cents: sales.reduce((sum, row) => sum + Number(row.sale_amount_cents), 0),
          received_cents: cents(paid) + entries.reduce((sum, row) => sum + Number(row.entry_cents), 0),
          credmais_share_cents:
            paid.reduce((sum, row) => sum + Number(row.amount_cents) - shareOf(row.id), 0) -
            cents(myPayouts.filter((row) => row.source === "advance" && row.status === "completed" && after(row.completed_at))),
          open_cents: cents(open),
          overdue_cents: cents(open.filter((row) => String(row.due_on) < day)),
          payout_pending_cents: cents(myPayouts.filter((row) => ["pending", "processing", "failed"].includes(String(row.status)))),
          payout_completed_cents: cents(myPayouts.filter((row) => row.status === "completed" && after(row.completed_at))),
        };
      }),
    };
  }
  // Fictitious monthly series for the dashboards and charts: 12 months ending in the current one, integer cents.
  if (!scope && (name === "operator_monthly_series" || name === "operator_sales_monthly_totals")) {
    const scale = typeof args.p_store_id === "string" ? 0.3 : 1;
    const months = monthKeys(Math.min(Math.max(Number(args.p_months) || 12, 1), 36));
    return {
      data: months.map((month, i) => {
        const f = curve(i, months.length),
          applications = Math.round(120 * f * scale),
          approved = Math.round(applications * 0.66),
          sales = Math.round(applications * 0.5);
        const totals = { month: `${month}-01`, sold_cents: cents100(sales * 118_000) };
        if (name === "operator_sales_monthly_totals") return totals;
        return {
          ...totals,
          applications,
          approved,
          rejected: Math.round(applications * 0.22),
          sales,
          overdue_cents: cents100(1_150_000 * f * scale),
        };
      }),
    };
  }
  if (name === "financial_report" && !scope) {
    const from = String(args.p_from ?? "").slice(0, 7),
      to = String(args.p_to ?? today()).slice(0, 7);
    const months = monthKeys(24).filter((month) => month >= from && month <= to);
    return {
      data: months.map((month, i) => {
        const f = curve(i + 24 - months.length, 24),
          installments = cents100(9_200_000 * f),
          entries = cents100(2_100_000 * f),
          lateCharges = cents100(installments * 0.025);
        const payouts = cents100((installments + entries) * 0.62),
          fees = cents100(1_400_000 + 20_000 * i);
        return {
          month: `${month}-01`,
          installments_received_cents: installments,
          late_charges_cents: lateCharges,
          entries_received_cents: entries,
          payouts_generated_cents: payouts,
          commission_cents: cents100((installments + entries) * 0.05),
          fees_received_cents: fees,
          credmais_revenue_cents: installments + lateCharges + entries - payouts + fees,
        };
      }),
    };
  }
  // Open installments by days late, straight from the fictitious installments.
  if (name === "receivables_aging" && !scope) {
    return {
      data: table("stores")
        .map((store) => {
          const open = table("installments").filter((row) => row.store_id === store.id && isOpen(row));
          const band = (min: number, max: number) => cents(open.filter((row) => lateDays(row) >= min && lateDays(row) <= max));
          return {
            store_id: store.id,
            store_name: store.name,
            current_cents: cents(open.filter((row) => lateDays(row) <= 0)),
            d1_30_cents: band(1, 30),
            d31_60_cents: band(31, 60),
            d61_90_cents: band(61, 90),
            d90_plus_cents: band(91, 1_000_000),
            overdue_count: open.filter((row) => lateDays(row) > 0).length,
          };
        })
        .filter((row) => row.current_cents + row.d1_30_cents + row.d31_60_cents + row.d61_90_cents + row.d90_plus_cents > 0),
    };
  }
  if (name === "overdue_buckets" && !scope) {
    const mins = (args.p_mins as number[] | undefined) ?? [],
      maxs = (args.p_maxs as number[] | undefined) ?? [];
    const open = table("installments").filter((row) => isOpen(row) && lateDays(row) > 0);
    return {
      data: mins.map((min, i) => {
        const items = open.filter((row) => lateDays(row) >= min && lateDays(row) <= maxs[i]);
        return { bucket: i + 1, item_count: items.length, amount_cents: cents(items) };
      }),
    };
  }
  if (name === "operator_portfolio_report" && !scope) {
    const stores = table("stores").filter(
      (store) => (!args.p_store_id || store.id === args.p_store_id) && (!args.p_segment || store.segment === args.p_segment),
    );
    const ids = new Set(stores.map((store) => store.id));
    const open = table("installments").filter((row) => ids.has(row.store_id) && isOpen(row) && !row.agreement_id && !row.written_off_at);
    const rates = [300, 1000, 3000, 5000, 10000];
    const starts = [1, 31, 61, 91, 181];
    const band = (items: Row[], min: number, max: number) => items.filter((row) => lateDays(row) >= min && lateDays(row) <= max);
    const policy = { version: 1, rates_bps: rates, changed_at: "2026-11-01T12:00:00Z" };
    const aging = stores.map((store) => {
      const items = open.filter((row) => row.store_id === store.id);
      return {
        store_id: store.id,
        store_name: store.name,
        current_cents: cents(band(items, -Infinity, 0)),
        d1_30_cents: cents(band(items, 1, 30)),
        d31_60_cents: cents(band(items, 31, 60)),
        d61_90_cents: cents(band(items, 61, 90)),
        d90_plus_cents: cents(band(items, 91, Infinity)),
        overdue_count: band(items, 1, Infinity).length,
      };
    });
    const buckets = rates.map((rate, index) => {
      const items = band(open, starts[index], starts[index + 1] ? starts[index + 1] - 1 : Infinity);
      return {
        bucket: index + 1,
        item_count: items.length,
        amount_cents: cents(items),
        rate_bps: rate,
        provision_cents: Math.round((cents(items) * rate) / 10000),
      };
    });
    return { data: { as_of: today(), policy, history: [policy], aging, buckets } };
  }
  if (name === "sales_cohort_report" && !scope) {
    const from = String(args.p_from ?? "").slice(0, 7);
    const months = [...new Set(table("sales").map((sale) => brazilDay(sale.created_at).slice(0, 7)))]
      .filter((month) => month >= from)
      .sort();
    return {
      data: months.map((month) => {
        const sales = table("sales").filter((sale) => brazilDay(sale.created_at).slice(0, 7) === month),
          live = sales.filter((sale) => sale.status !== "cancelled");
        const items = table("installments").filter((row) => live.some((sale) => sale.id === row.sale_id) && row.status !== "cancelled");
        const late = items.filter((row) => isOpen(row) && lateDays(row) > 0);
        return {
          month,
          sales: live.length,
          sold_cents: sum(live.map((sale) => Number(sale.sale_amount_cents))),
          cancelled: sales.length - live.length,
          financed_cents: cents(items),
          paid_cents: cents(items.filter((row) => row.status === "paid")),
          late_cents: cents(late),
          late30_cents: cents(late.filter((row) => lateDays(row) > 30)),
        };
      }),
    };
  }
  if (name === "operator_portfolio_roll_rate" && !scope) {
    const [year, month] = today().split("-").map(Number);
    return {
      data: {
        months: Array.from({ length: 11 }, (_, offset) => ({
          previous_month: new Date(Date.UTC(year, month - 2 - offset, 1)).toISOString().slice(0, 10),
          next_month: new Date(Date.UTC(year, month - 1 - offset, 1)).toISOString().slice(0, 10),
          unit_count: 0,
          transitions: [],
        })),
      },
    };
  }
  if (name === "store_home_summary" && scope && args.p_store_id === scope) {
    const day = today(),
      since90 = daysAgoIso(90);
    const sold = liveSales().filter((row) => brazilDay(row.created_at) === day),
      payouts = mine("store_payouts").filter((row) => row.status !== "cancelled" && brazilDay(row.created_at) === day);
    const decisions = mine("application_decisions").filter(
      (row) => String(row.created_at) >= since90 && row.action !== "needs_information",
    );
    const waits = mine("applications").flatMap((app) => {
      const first = mine("application_decisions")
        .filter((row) => row.application_id === app.id)
        .map((row) => String(row.created_at))
        .sort()[0];
      return first && app.submitted_at && String(app.created_at) >= since90 && first >= String(app.submitted_at)
        ? [(Date.parse(first) - Date.parse(String(app.submitted_at))) / 60_000]
        : [];
    });
    const series = (base: number) => monthKeys(6).map((month, i) => ({ month, cents: cents100(base * curve(i + 6, 12)) }));
    return {
      data: {
        sold_by_month: series(4_300_000),
        paid_by_month: series(2_700_000),
        today_sales: { count: sold.length, cents: sum(sold.map((row) => Number(row.sale_amount_cents))) },
        today_payouts: { count: payouts.length, cents: cents(payouts) },
        late_sales: new Set(
          mine("installments")
            .filter((row) => isOpen(row) && String(row.due_on) < day)
            .map((row) => row.sale_id),
        ).size,
        decisions_final: decisions.length,
        decisions_approved: decisions.filter((row) => row.action === "approved").length,
        avg_wait_minutes: waits.length ? Math.round(sum(waits) / waits.length) : null,
        waiting_now: mine("applications").filter((row) => row.customer_waiting && ["submitted", "in_review"].includes(String(row.status)))
          .length,
      },
    };
  }
  // The fictitious dataset has no reconciliation exceptions nor per-operator timings.
  if ((name === "operator_reconciliation_summary" || name === "operator_review_times") && !scope) return { data: [] };
  if (name === "operator_reconciliation_page" && !scope) return { data: { count: 0, page: 1, page_size: 100, items: [] } };
  // No quotation, interest or aftersale source records are present in this preview dataset.
  if (name === "store_agenda_page" && scope) return { data: { count: 0, today: today(), items: [] } };
  if (name === "operator_insights" && !scope) {
    const days = Math.min(365, Math.max(7, Number(args.p_days) || 30)),
      since = daysAgoIso(days);
    const applications = table("applications").filter((row) => row.submitted_at && String(row.submitted_at) >= since);
    const forms = table("pre_applications").filter((row) => String(row.created_at) >= since);
    const sales = table("sales").filter((row) => row.status !== "cancelled" && String(row.created_at) >= since);
    const stores = table("stores").filter((row) => row.active && !String(row.slug).startsWith("loja-teste-qa-"));
    const approved = (rows: Row[]) => rows.filter((row) => row.status === "approved" || row.status === "sale_completed").length;
    const countBy = (key: (row: Row) => number) =>
      applications.reduce<Record<string, number>>((result, row) => ({ ...result, [key(row)]: (result[key(row)] ?? 0) + 1 }), {});
    const byStore = stores
      .map((store) => {
        const sent = applications.filter((row) => row.store_id === store.id);
        return {
          store_id: store.id,
          store: store.name,
          submitted: sent.length,
          approved: approved(sent),
          rejected: sent.filter((row) => row.status === "rejected").length,
          forms: forms.filter((row) => row.store_id === store.id).length,
        };
      })
      .sort((a, b) => b.submitted - a.submitted);
    const cities = new Map<string, { city: string; sales: number; cents: number }>();
    const segments = new Map<string, { segment: string; sales: number; cents: number }>();
    for (const sale of sales) {
      const customer = table("customers").find((row) => row.id === appOf(sale)?.customer_id);
      const store = stores.find((row) => row.id === sale.store_id);
      const city = `${customer?.city || "sem cidade"}${customer?.state ? `/${customer.state}` : ""}`,
        segment = String(store?.segment ?? "outros");
      const cityRow = cities.get(city) ?? { city, sales: 0, cents: 0 },
        segmentRow = segments.get(segment) ?? { segment, sales: 0, cents: 0 };
      cities.set(city, { city, sales: cityRow.sales + 1, cents: cityRow.cents + Number(sale.sale_amount_cents) });
      segments.set(segment, { segment, sales: segmentRow.sales + 1, cents: segmentRow.cents + Number(sale.sale_amount_cents) });
    }
    const agreements = table("agreements").filter((row) => String(row.created_at) >= since);
    const firstUnpaid = table("installments")
      .filter((row) => row.installment_number === 1 && isOpen(row) && String(row.due_on) < today() && !row.agreement_id)
      .flatMap((row) => {
        const sale = table("sales").find((sale) => sale.id === row.sale_id && sale.status === "active");
        if (!sale) return [];
        return [
          {
            application_id: sale.application_id,
            name: table("customers").find((customer) => customer.id === appOf(sale)?.customer_id)?.full_name,
            store: table("stores").find((store) => store.id === sale.store_id)?.name,
            due_on: row.due_on,
            cents: row.amount_cents,
          },
        ];
      })
      .sort((a, b) => String(a.due_on).localeCompare(String(b.due_on)))
      .slice(0, 50);
    return {
      data: {
        days,
        funnel: {
          forms: forms.length,
          submitted: applications.length,
          approved: approved(applications),
          sales: sales.length,
          paid_off: sales.filter((sale) => !table("installments").some((row) => row.sale_id === sale.id && isOpen(row))).length,
        },
        by_store: byStore,
        by_hour: countBy((row) => brazilHour(row.submitted_at)),
        by_weekday: countBy((row) => new Date(`${brazilDay(row.submitted_at)}T12:00:00Z`).getUTCDay()),
        by_city: [...cities.values()].sort((a, b) => b.cents - a.cents).slice(0, 15),
        by_segment: [...segments.values()].map((row) => ({
          segment: row.segment,
          sales: row.sales,
          avg_cents: Math.round(row.cents / row.sales),
        })),
        agreements: {
          count: agreements.length,
          total_cents: sum(agreements.map((row) => Number(row.total_cents))),
          discount_cents: sum(agreements.map((row) => Number(row.discount_cents))),
        },
        cancellations: {
          sales: table("sales").filter((row) => row.status === "cancelled" && String(row.created_at) >= since).length,
          requests: table("sale_cancellation_requests").filter((row) => String(row.created_at) >= since).length,
          returns: table("sale_cancellation_requests").filter((row) => String(row.created_at) >= since && row.kind === "devolucao").length,
        },
        inactive_stores: stores
          .filter((store) => !table("applications").some((row) => row.store_id === store.id && String(row.submitted_at) > daysAgoIso(30)))
          .map((store) => ({
            id: store.id,
            name: store.name,
            last:
              table("applications")
                .filter((row) => row.store_id === store.id && row.submitted_at)
                .map((row) => String(row.submitted_at))
                .sort()
                .at(-1) ?? null,
          })),
        refusal_alerts: byStore
          .filter((row) => row.approved + row.rejected >= 5 && row.rejected / (row.approved + row.rejected) > 0.5)
          .map((row) => ({ id: row.store_id, name: row.store, rejected: row.rejected, decided: row.approved + row.rejected })),
        contacts_to_fix: table("customers").filter(
          (row) => String(row.phone ?? "").replace(/\D/g, "").length < 10 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(row.email ?? "")),
        ).length,
        first_unpaid: firstUnpaid,
      },
    };
  }
  if (name === "store_aftersales_page" && scope) {
    const day = today();
    const visible = mine("sales").flatMap((sale) => {
      const app = mine("applications").find((row) => row.id === sale.application_id);
      const customer = app && mine("customers").find((row) => row.id === app.customer_id);
      if (!app || !customer) return [];
      const event = mine("store_aftersale_events")
        .filter((row) => row.sale_id === sale.id)
        .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)) || String(b.id).localeCompare(String(a.id)))[0];
      const scheduledOn = typeof event?.scheduled_on === "string" ? event.scheduled_on : null;
      const deadline = ["picked_up", "delivered", "resolved"].includes(String(event?.kind))
        ? "closed"
        : !scheduledOn
          ? "none"
          : scheduledOn < day
            ? "late"
            : scheduledOn === day
              ? "today"
              : "upcoming";
      return [
        {
          id: sale.id,
          application_id: sale.application_id,
          status: sale.status,
          created_at: sale.created_at,
          sale_amount_cents: String(sale.sale_amount_cents),
          protocol: app.protocol,
          description: app.sale_description,
          customer_id: customer.id,
          customer_name: customer.full_name,
          aftersale_kind: event?.kind ?? null,
          scheduled_on: scheduledOn,
          deadline_state: deadline,
        },
      ];
    });
    const query = String(args.p_query ?? "").toLocaleLowerCase("pt-BR");
    const rows = visible
      .filter(
        (row) =>
          (!query ||
            [row.description, row.protocol, row.customer_name].some((value) =>
              String(value ?? "")
                .toLocaleLowerCase("pt-BR")
                .includes(query),
            )) &&
          (!args.p_aftersale || (row.aftersale_kind ?? "no_event") === args.p_aftersale) &&
          (!args.p_deadline || row.deadline_state === args.p_deadline) &&
          (!args.p_stage || row.status === args.p_stage) &&
          (!args.p_from || brazilDay(row.created_at) >= String(args.p_from)) &&
          (!args.p_until || brazilDay(row.created_at) <= String(args.p_until)),
      )
      .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)) || String(b.id).localeCompare(String(a.id)));
    const page = Math.max(1, Math.min(1000000, Number(args.p_page) || 1)),
      size = Math.max(1, Math.min(5001, Number(args.p_page_size) || 20));
    return {
      data: {
        total: rows.length,
        items: rows.slice((page - 1) * size, page * size),
        focused: visible.find((row) => row.id === args.p_id) ?? null,
      },
    };
  }
  // Read-only demo pages for quotations and interests; the forms stay disabled in preview.
  if ((name === "store_quotations_page" || name === "store_interests_page") && scope) {
    const quotations = name === "store_quotations_page";
    const items = (
      quotations
        ? [
            {
              id: "demo-orcamento-1",
              description: "Geladeira frost free (exemplo)",
              stage: "sent",
              amount_cents: 259900,
              entry_cents: 20000,
              installment_count: 10,
              payment_frequency: "monthly",
              valid_until: addDays(today(), -2),
              customer_name: "Larissa Campos Freire",
              cancelled_interest: false,
              created_at: daysAgoIso(5),
            },
            {
              id: "demo-orcamento-2",
              description: "Sofá retrátil (exemplo)",
              stage: "sent",
              amount_cents: 189900,
              entry_cents: 0,
              installment_count: 8,
              payment_frequency: "monthly",
              valid_until: today(),
              customer_name: "Ricardo Nogueira Sales",
              cancelled_interest: false,
              created_at: daysAgoIso(3),
            },
          ]
        : [
            {
              id: "demo-interesse-1",
              description: "Fogão 5 bocas (exemplo)",
              stage: "new",
              amount_cents: 89900,
              entry_cents: 0,
              installment_count: 6,
              payment_frequency: "monthly",
              contact_name: "Vanessa Prado Leite",
              contact_phone: "(11) 98000-1001",
              contact_shared_at: daysAgoIso(1),
              customer_id: null,
              created_at: daysAgoIso(1),
            },
          ]
    ).filter((row) => !args.p_id || row.id === args.p_id);
    return { data: { total: items.length, items } };
  }
  if (name === "store_commercial_alerts" && scope) {
    return {
      data: {
        expired_quotes: 1,
        expiring_quotes: 2,
        overdue_contacts: 1,
        today_contacts: 1,
        new_leads: 2,
        total: 4,
        items: [
          {
            kind: "quotation",
            id: "demo-orcamento-1",
            label: "Orçamento de geladeira (exemplo)",
            href: "/loja/orcamentos",
            due_date: addDays(today(), -2),
          },
          { kind: "quotation", id: "demo-orcamento-2", label: "Orçamento de sofá (exemplo)", href: "/loja/orcamentos", due_date: today() },
          {
            kind: "interest",
            id: "demo-interesse-1",
            label: "Interesse em fogão (exemplo)",
            href: "/loja/orcamentos",
            due_date: addDays(today(), -1),
          },
          {
            kind: "interest",
            id: "demo-interesse-2",
            label: "Interesse em notebook (exemplo)",
            href: "/loja/orcamentos",
            due_date: today(),
          },
        ],
      },
    };
  }
  // Store screens that share the operator's sample answers, limited to the active store.
  if (scope !== null && (name === "store_pix_change_status" || name === "commercial_funnel")) {
    return { data: operatorData(name, name === "commercial_funnel" ? { ...args, p_store: scope } : args) };
  }
  if (scope === null && name === "operator_settings_history") return { data: { count: 0, items: [] } };
  return undefined;
}
