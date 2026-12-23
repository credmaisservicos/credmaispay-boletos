// Part of the preview RPC emulation (see ../rpc.ts).
import "server-only";
import { PREVIEW_FIELD_ID } from "@/lib/preview/fixtures";
import { PreviewRpcContext, PreviewRpcResult, Row, brazilDay, cents, isOpen, lateDays, sum, table, today } from "./shared";
import { previewApplicationRequestList } from "./requests";

export function basicsRpc(ctx: PreviewRpcContext): PreviewRpcResult {
  const { name, args, scope, networkAdmin, actorId, inScope, appOf } = ctx;
  if (name === "get_field_commission_policy")
    return scope ? null : { data: { release_event: "entry_paid", delay_days: 0, cancellation: "review" } };
  if (name === "collection_policy_calendar")
    return { data: { ...table("platform_settings")[0], holidays: table("holidays").map((row) => row.day) } };
  if (name === "operator_inactive_monthly_fees") return scope ? null : { data: { count: 0, items: [] } };
  if (name === "application_request_list") return previewApplicationRequestList(args, scope);
  // Network tools of the matrix: empty in the demo (no sale or stock movement happens there).
  // Demo contacts behave as confirmed by the customer: the store sees them protected.
  if (name === "customer_contact_locked") return { data: true };
  if (name === "unit_network_notices") return scope ? { data: [] } : null;
  if (name === "store_network_pending")
    return scope && networkAdmin ? { data: { today: new Date().toISOString().slice(0, 10), counts: [], items: [] } } : null;
  if (name === "store_network_stock") return scope && networkAdmin ? { data: { page: 1, total: 0, products: [] } } : null;
  if (name === "store_network_transfers" || name === "network_notices_overview")
    return scope && networkAdmin ? { data: { page: 1, items: [] } } : null;
  if (name === "network_store_defaults" || name === "network_goals") return scope && networkAdmin ? { data: [] } : null;
  if (name === "read_audited_sale_contract") {
    if (actorId === PREVIEW_FIELD_ID) return { data: [] };
    const contract = table("sale_contracts").find((row) => row.sale_id === args.p_sale_id && (!scope || row.store_id === scope));
    if (!contract) return { data: [] };
    const {
      status,
      template_version,
      body,
      body_sha256,
      created_at,
      accepted_at,
      accepted_name,
      accepted_ip,
      accepted_user_agent,
      accepted_pdf_sha256,
      accepted_channel,
    } = contract;
    return {
      data: [
        {
          status,
          template_version,
          body,
          body_sha256,
          created_at,
          accepted_at,
          accepted_name,
          accepted_ip: scope ? null : accepted_ip,
          accepted_user_agent: scope ? null : accepted_user_agent,
          accepted_pdf_sha256,
          accepted_channel,
        },
      ],
    };
  }
  if (name === "operator_announcement_page" && !scope) {
    const all = table("store_announcements")
      .slice()
      .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)) || String(b.id).localeCompare(String(a.id)));
    const active = table("stores").filter((row) => row.active && !String(row.slug ?? "").startsWith("loja-teste-qa-"));
    const bySegment = new Map<string, number>();
    for (const row of active) if (typeof row.segment === "string") bySegment.set(row.segment, (bySegment.get(row.segment) ?? 0) + 1);
    const reads = new Map<unknown, Set<unknown>>();
    for (const row of table("store_announcement_reads")) {
      const stores = reads.get(row.announcement_id) ?? new Set<unknown>();
      stores.add(row.store_id);
      reads.set(row.announcement_id, stores);
    }
    const byStoreId = new Map(active.map((store) => [store.id, store.name]));
    const page = Math.min(Number(args.p_page) || 1, Math.max(1, Math.ceil(all.length / 50)));
    const now = new Date().toISOString();
    return {
      data: {
        count: all.length,
        page,
        segments: [...bySegment.keys()].sort(),
        scheduled: all.filter((row) => !row.cancelled_at && String(row.visible_from) > now).length,
        cancelled: all.filter((row) => row.cancelled_at).length,
        read_total: all.reduce((sum, row) => sum + (reads.get(row.id)?.size ?? 0), 0),
        rows: all
          .slice((page - 1) * 50, page * 50)
          .map((row) => ({
            ...row,
            read_count: reads.get(row.id)?.size ?? 0,
            target_name: byStoreId.get(row.store_id) ?? null,
            target_count:
              row.audience === "store" ? 1 : row.audience === "segment" ? (bySegment.get(String(row.segment)) ?? 0) : active.length,
          })),
      },
    };
  }
  if (name === "operator_sales_page" && !scope) {
    const query = String(args.p_query ?? "").toLocaleLowerCase("pt-BR"),
      digits = query.replace(/\D/g, "");
    const active = table("sales")
      .filter(
        (sale) =>
          inScope(sale) &&
          (!args.p_status || sale.status === args.p_status) &&
          (!args.p_from || brazilDay(sale.created_at) >= String(args.p_from)) &&
          (!args.p_until || brazilDay(sale.created_at) <= String(args.p_until)),
      )
      .map((sale) => {
        const app = appOf(sale),
          customer = table("customers").find((row) => row.id === app?.customer_id && row.store_id === sale.store_id);
        const store = table("stores").find((row) => row.id === sale.store_id);
        return { sale, app, customer, store };
      })
      .filter(
        ({ app, customer }) =>
          !query ||
          [app?.protocol, customer?.full_name].some((value) =>
            String(value ?? "")
              .toLocaleLowerCase("pt-BR")
              .includes(query),
          ) ||
          (digits.length >= 3 && String(customer?.cpf ?? "").includes(digits)),
      )
      .sort(
        (a, b) => String(b.sale.created_at).localeCompare(String(a.sale.created_at)) || String(b.sale.id).localeCompare(String(a.sale.id)),
      );
    const exporting = args.p_export === true;
    const start = exporting
      ? Math.max(0, active.findIndex(({ sale }) => sale.id === args.p_after_id) + 1)
      : (Math.max(1, Number(args.p_page) || 1) - 1) * 50;
    const rows = active.slice(start, start + (exporting ? 500 : 50)).map(({ sale, app, customer, store }) => {
      const {
        id,
        store_id,
        application_id,
        status,
        sale_amount_cents,
        entry_cents,
        installment_count,
        total_installments_cents,
        entry_status,
        created_at,
      } = sale;
      const parts = table("installments").filter((part) => part.sale_id === id && part.store_id === store_id);
      const open = parts.filter(isOpen);
      return {
        id,
        store_id,
        application_id,
        status,
        sale_amount_cents,
        entry_cents,
        installment_count,
        total_installments_cents,
        entry_status,
        created_at,
        customerName: customer?.full_name ?? "Cliente",
        protocol: app?.protocol ?? "",
        storeName: store?.name ?? "Loja",
        paidCount: parts.filter((part) => part.status === "paid").length,
        overdueCount: open.filter((part) => String(part.due_on) < String(args.p_today)).length,
        openCents: cents(open),
      };
    });
    return { data: { total: exporting ? null : active.length, rows } };
  }
  if (!scope && name === "operator_ratings_totals") {
    const scores = table("customer_ratings").filter(
      (row) =>
        inScope(row) &&
        (args.p_score == null || args.p_score === row.store_stars || args.p_score === row.service_stars) &&
        (!args.p_comments || (row.comment != null && row.comment !== "")),
    );
    const feedback = table("customer_requests");
    return {
      data: [
        ...[1, 2, 3, 4, 5].flatMap((stars) => [
          { group_name: "store", stars, total: scores.filter((row) => row.store_stars === stars).length },
          { group_name: "service", stars, total: scores.filter((row) => row.service_stars === stars).length },
          { group_name: "support", stars, total: feedback.filter((row) => row.feedback === stars).length },
        ]),
        {
          group_name: "low",
          stars: 0,
          total: scores.filter((row) => Number(row.store_stars) <= 2 || Number(row.service_stars) <= 2).length,
        },
      ],
    };
  }
  if (!scope && name === "operator_overdue_workbench") {
    const overdue = table("installments")
      .filter((row) => isOpen(row) && lateDays(row) > 0)
      .map((row) => ({ ...row, late_days: lateDays(row) }) as Row)
      .sort((a, b) => String(a.due_on).localeCompare(String(b.due_on)) || String(a.id).localeCompare(String(b.id)));
    const search = String(args.p_query ?? "").toLocaleLowerCase("pt-BR");
    const filtered = overdue.filter((row) => {
      if (
        !inScope(row) ||
        Number(row.late_days) < Number(args.p_min_days) ||
        (args.p_max_days != null && Number(row.late_days) > Number(args.p_max_days))
      )
        return false;
      if (!search) return true;
      const sale = table("sales").find((sale) => sale.id === row.sale_id);
      const app = sale ? appOf(sale) : undefined;
      const customer = table("customers").find((customer) => customer.id === app?.customer_id);
      const store = table("stores").find((store) => store.id === row.store_id);
      return [app?.protocol, customer?.full_name, store?.name].some((value) =>
        String(value ?? "")
          .toLocaleLowerCase("pt-BR")
          .includes(search),
      );
    });
    const start = (Number(args.p_page) - 1) * 50;
    const items = filtered.slice(start, start + 50);
    const sales = new Set(overdue.map((row) => row.sale_id));
    const last = new Map<unknown, Row>();
    for (const contact of [...table("collection_contacts")].sort(
      (a, b) => String(b.created_at).localeCompare(String(a.created_at)) || String(b.id).localeCompare(String(a.id)),
    )) {
      if (sales.has(contact.sale_id) && !last.has(contact.sale_id)) last.set(contact.sale_id, contact);
    }
    const promises = [...last.values()]
      .filter((contact) => contact.promised_on && String(contact.promised_on) <= today() && (contact.promise_status ?? "open") === "open")
      .sort((a, b) => String(a.promised_on).localeCompare(String(b.promised_on)));
    const aging = [7, 15, 30, 60, 90, Infinity].map((max, index, bounds) => {
      const rows = overdue.filter((row) => Number(row.late_days) > (bounds[index - 1] ?? 0) && Number(row.late_days) <= max);
      return { bucket: index + 1, count: rows.length, cents: cents(rows) };
    });
    const storeRank = table("stores")
      .map((store) => ({ id: store.id, cents: cents(overdue.filter((row) => row.store_id === store.id)) }))
      .filter((store) => store.cents > 0)
      .sort((a, b) => b.cents - a.cents)
      .slice(0, 6);
    const picked = overdue.find((row) => row.id === args.p_selected) ?? null;
    return {
      data: {
        items,
        total: filtered.length,
        total_count: overdue.length,
        total_cents: cents(overdue),
        aging,
        store_rank: storeRank,
        no_contact: sales.size - last.size,
        promises_due: promises.length,
        agenda: promises.slice(0, 20),
        contacts: [...last.values()].filter((contact) => items.some((row) => row.sale_id === contact.sale_id)),
        picked,
        picked_siblings: picked ? overdue.filter((row) => row.sale_id === picked.sale_id).length : null,
      },
    };
  }
  if (!scope && (name === "operator_store_directory_metrics" || name === "operator_store_directory_snapshot")) {
    const ids =
      name === "operator_store_directory_snapshot"
        ? table("stores").map((store) => store.id)
        : Array.isArray(args.p_stores)
          ? args.p_stores
          : [];
    return {
      data: ids.map((store_id) => {
        const open = table("installments").filter((row) => row.store_id === store_id && isOpen(row));
        return {
          store_id,
          blocked: false,
          open_cents: cents(open),
          overdue_cents: cents(open.filter((row) => String(row.due_on) < today())),
          sold_cents: sum(
            table("sales")
              .filter((row) => row.store_id === store_id && brazilDay(row.created_at) >= String(args.p_since))
              .map((row) => Number(row.sale_amount_cents)),
          ),
          open_count: table("applications").filter(
            (row) => row.store_id === store_id && ["submitted", "in_review", "needs_information"].includes(String(row.status)),
          ).length,
        };
      }),
    };
  }
  if (!scope && name === "operator_fee_months") {
    const fees = table("store_fees").filter(
      (row) => String(row.reference_month) >= String(args.p_from) && String(row.reference_month) <= String(args.p_to),
    );
    return {
      data: [...new Set(fees.map((row) => row.reference_month))].map((month) => {
        const invoices = fees.filter((row) => row.reference_month === month && row.status !== "cancelled");
        const paid = invoices.filter((row) => row.status === "paid");
        return { month, invoice_count: invoices.length, paid_count: paid.length, paid_cents: cents(paid) };
      }),
    };
  }
  if (!scope && name === "operator_preapproval_summary")
    return { data: { active_count: 0, active_cents: 0, largest_cents: null, expiring: 0, recent_count: 0, used_count: 0, stores: [] } };
  if (!scope && ["operator_preapproval_candidates", "operator_preapproval_campaign"].includes(name)) return { data: [] };
  if (name === "store_payout_account") {
    const store = table("stores").find((row) => row.id === args.p_store_id && (!scope || row.id === scope));
    if (!store) return { data: [] };
    const destination = typeof store.payout_destination === "string" ? store.payout_destination : null;
    return {
      data: [
        {
          payout_method: store.payout_method ?? null,
          payout_destination: scope && destination ? `••••${destination.length > 4 ? destination.slice(-4) : ""}` : destination,
          payout_pix_key_type: scope ? null : (store.payout_pix_key_type ?? null),
        },
      ],
    };
  }
  return undefined;
}
