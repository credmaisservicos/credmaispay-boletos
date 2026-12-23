// Part of the preview RPC emulation (see ../rpc.ts).
import "server-only";
import { createHash } from "node:crypto";
import { PreviewRpcContext, PreviewRpcResult, Row, addDays, brazilDay, cents, daysAgoIso, isOpen, table, today } from "./shared";

export function billingAndPayoutsRpc(ctx: PreviewRpcContext): PreviewRpcResult {
  const { name, args, scope, inScope, mine, appOf } = ctx;
  if (!scope && (name === "operator_billing_installment_page" || name === "operator_billing_reminder_page")) {
    const isInstallment = name === "operator_billing_installment_page";
    const query = String(args.p_query ?? "")
      .slice(0, 100)
      .toLocaleLowerCase("pt-BR");
    const filter = args.p_filter;
    const start = String(args.p_today);
    const end = isInstallment ? addDays(start, 7) : "";
    const targetInstallment = (job: Row) =>
      table("installments").find((item) => item.id === job.installment_id && item.store_id === job.store_id);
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
      const saleId = isInstallment ? row.sale_id : (targetInstallment(row)?.sale_id ?? agreementSaleId(row));
      const sale = table("sales").find((item) => item.id === saleId && item.store_id === row.store_id);
      const application = sale ? appOf(sale) : undefined;
      const customer = application
        ? table("customers").find((item) => item.id === application.customer_id && item.store_id === row.store_id)
        : undefined;
      const store = table("stores").find((item) => item.id === row.store_id);
      return [customer?.full_name, application?.protocol, store?.name].some(
        (item) => typeof item === "string" && item.toLocaleLowerCase("pt-BR").includes(query),
      );
    };
    const dateColumn = isInstallment ? "due_on" : "scheduled_on";
    const ascending = isInstallment ? filter !== "pagas" && filter !== "todas" : ["scheduled", "sending"].includes(String(args.p_status));
    const rows = table(isInstallment ? "installments" : "notification_jobs")
      .filter(matches)
      .sort((a, b) => {
        const byDate = String(a[dateColumn]).localeCompare(String(b[dateColumn]));
        return (ascending ? byDate : -byDate) || String(a.id).localeCompare(String(b.id));
      });
    const page = Math.min(Math.max(1, Number(args.p_page) || 1), Math.max(1, Math.ceil(rows.length / 50)));
    return { data: { page, total: rows.length, rows: rows.slice((page - 1) * 50, page * 50) } };
  }
  if (!scope && name === "operator_billing_agenda") {
    const from = String(args.p_from),
      until = addDays(from, 34);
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
    return {
      data: [...groups].map(([key, items]) => {
        const [store_id, view] = key.split("|");
        return { store_id, view, installment_count: items.length, amount_cents: cents(items) };
      }),
    };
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
    return {
      data: Object.entries(buckets).map(([bucket, items]) => ({ bucket, installment_count: items.length, amount_cents: cents(items) })),
    };
  }
  if (
    (["store_payout_page", "store_payout_statement", "store_payout_statement_export"].includes(name) && scope) ||
    (name === "operator_payout_page" && !scope)
  ) {
    const operator = name === "operator_payout_page",
      exportMode = args.p_export === true;
    const statement = name === "store_payout_statement" || name === "store_payout_statement_export";
    const asOf = String(args.p_at ?? new Date().toISOString());
    const storeId = operator ? args.p_store_id : scope;
    const query = String(args.p_query ?? "").toLocaleLowerCase("pt-BR"),
      digits = query.replace(/[^0-9]/g, "");
    const statuses = Array.isArray(args.p_statuses) ? args.p_statuses : null;
    const filtered: Row[] = table("store_payouts").flatMap((payout) => {
      const dateValue = args.p_basis === "credito" ? payout.completed_at : payout.created_at;
      if (!dateValue || (args.p_basis === "credito" && payout.status !== "completed")) return [];
      const expectedStart = Date.parse(String(payout.approved_at ?? ""));
      const expected = Number.isFinite(expectedStart) ? expectedStart + 86_400_000 : null;
      const credit = Date.parse(String(payout.completed_at ?? ""));
      const late =
        expected !== null &&
        (payout.status === "completed"
          ? credit > expected
          : ["pending", "processing", "failed"].includes(String(payout.status)) && Date.parse(asOf) > expected);
      if (
        (storeId && payout.store_id !== storeId) ||
        (statuses && !statuses.includes(payout.status)) ||
        (args.p_source && payout.source !== args.p_source) ||
        (args.p_from && brazilDay(dateValue) < String(args.p_from)) ||
        (args.p_to && brazilDay(dateValue) > String(args.p_to)) ||
        (args.p_late && !late) ||
        (statement && Date.parse(String(payout.created_at)) > Date.parse(asOf))
      )
        return [];
      const sale = table("sales").find((row) => row.id === payout.sale_id && row.store_id === payout.store_id);
      const app = table("applications").find((row) => row.id === sale?.application_id && row.store_id === payout.store_id);
      const customer = table("customers").find((row) => row.id === app?.customer_id && row.store_id === payout.store_id);
      if (
        query &&
        !String(customer?.full_name ?? "")
          .toLocaleLowerCase("pt-BR")
          .includes(query) &&
        !String(app?.protocol ?? "")
          .toLocaleLowerCase("pt-BR")
          .includes(query) &&
        (operator || digits.length < 3 || !String(customer?.cpf ?? "").includes(digits))
      )
        return [];
      const installment = table("installments").find((row) => row.id === payout.installment_id && row.store_id === payout.store_id);
      const store = table("stores").find((row) => row.id === payout.store_id);
      return [
        {
          id: payout.id,
          store_id: payout.store_id,
          sale_id: payout.sale_id,
          source: payout.source,
          installment_id: payout.installment_id ?? null,
          amount_cents: payout.amount_cents,
          gross_cents: payout.gross_cents,
          commission_cents: payout.commission_cents,
          status: payout.status,
          created_at: payout.created_at,
          completed_at: payout.completed_at ?? null,
          application_id: app?.id ?? null,
          customer_id: app?.customer_id ?? null,
          customer_name: customer?.full_name ?? null,
          protocol: app?.protocol ?? null,
          installment_number: installment?.installment_number ?? null,
          ...(statement ? { expected_at: expected === null ? null : new Date(expected).toISOString(), is_late: late } : {}),
          ...(operator
            ? {
                attempts: payout.attempts,
                last_error_code: payout.last_error_code ?? null,
                provider_transfer_id: payout.provider_transfer_id ?? null,
                processing_started_at: payout.processing_started_at ?? null,
                store_name: store?.name ?? null,
                payout_method: store?.payout_method ?? null,
              }
            : {}),
        },
      ];
    });
    const oldest = operator && !exportMode && statuses?.length === 1 && statuses[0] === "pending";
    filtered.sort(
      (a, b) =>
        (oldest ? 1 : -1) * String(a.created_at).localeCompare(String(b.created_at)) ||
        (operator ? 1 : -1) * String(a.id).localeCompare(String(b.id)),
    );
    const projected = (row: Row) => {
      const result = { ...row };
      delete result.customer_id;
      return result;
    };
    if (name === "store_payout_statement_export") {
      const signature = (row: Row) => createHash("sha256").update(JSON.stringify(row)).digest("hex");
      if (args.p_manifest)
        return {
          data: {
            at: asOf,
            count: filtered.length,
            amount_cents: cents(filtered),
            digest: createHash("sha256")
              .update(filtered.map((row) => signature(projected(row))).join(""))
              .digest("hex"),
          },
        };
      const previous = args.p_before_id
        ? filtered.findIndex((row) => row.id === args.p_before_id && row.created_at === args.p_before_at)
        : -1;
      const rows = filtered
        .slice(previous + 1, previous + 1001)
        .map(projected)
        .map((row) => ({ row, digest: signature(row) }));
      return { data: { at: asOf, rows } };
    }
    const size = exportMode ? (operator ? 20000 : 10000) : operator ? 100 : 50;
    const page = exportMode ? 1 : Math.min(Math.max(1, Number(args.p_page) || 1), Math.max(1, Math.ceil(filtered.length / size)));
    const per = new Map<string, Row>();
    if (!operator)
      for (const row of filtered) {
        const key = String(row.customer_id ?? ""),
          item = per.get(key);
        if (item) {
          item.amount_cents = Number(item.amount_cents) + Number(row.amount_cents);
          item.payout_count = Number(item.payout_count) + 1;
          if (String(row.application_id) < String(item.application_id)) item.application_id = row.application_id;
        } else
          per.set(key, {
            customer_name: row.customer_name ?? "Cliente",
            application_id: row.application_id,
            amount_cents: Number(row.amount_cents),
            payout_count: 1,
          });
      }
    const rows = filtered.slice((page - 1) * size, page * size).map(projected);
    return {
      data: {
        rows,
        count: filtered.length,
        page,
        amount_cents: cents(filtered),
        by_customer: [...per.values()].sort((a, b) => Number(b.amount_cents) - Number(a.amount_cents)).slice(0, 10),
      },
    };
  }
  if (name === "store_payout_calendar" && scope) {
    const month = String(args.p_month).slice(0, 7);
    const landed = new Map<string, number>();
    const planning = new Map<
      string,
      { day: string; kind: string; cents: number; count: number; first_generated: string; last_generated: string; application_id: unknown }
    >();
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
        const sale = table("sales").find((sale) => sale.id === row.sale_id && sale.store_id === scope);
        planning.set(key, {
          day,
          kind,
          cents: Number(row.amount_cents),
          count: 1,
          first_generated: generated,
          last_generated: generated,
          application_id: sale?.application_id ?? null,
        });
      }
    }
    return {
      data: { landed: [...landed].map(([day, cents]) => ({ day, cents })), planning: [...planning.values()], undated_cents: undated },
    };
  }
  if (name === "store_payout_credit_page" && scope) {
    const credits = mine("store_payouts").filter(
      (row) => row.status === "completed" && row.completed_at && brazilDay(row.completed_at) === args.p_day,
    );
    credits.sort(
      (left, right) =>
        String(left.completed_at).localeCompare(String(right.completed_at)) || String(left.id).localeCompare(String(right.id)),
    );
    const pageSize = 10;
    const page = Math.min(Number(args.p_page) || 1, Math.max(1, Math.ceil(credits.length / pageSize)));
    const rows = credits.slice((page - 1) * pageSize, page * pageSize).map((row) => {
      const sale = table("sales").find((sale) => sale.id === row.sale_id && sale.store_id === scope);
      return {
        id: row.id,
        amount_cents: Number(row.amount_cents),
        completed_at: row.completed_at,
        application_id: sale?.application_id ?? null,
      };
    });
    return { data: { count: credits.length, cents: cents(credits), page, rows } };
  }
  if (name === "payout_summary") {
    const rows = table("store_payouts").filter(inScope);
    return {
      data: ["pending", "processing", "completed", "failed"].map((status) => {
        const items = rows.filter((row) => row.status === status);
        return { status, payout_count: items.length, amount_cents: cents(items) };
      }),
    };
  }
  return undefined;
}
