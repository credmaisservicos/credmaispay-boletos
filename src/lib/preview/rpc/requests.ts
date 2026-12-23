// Part of the preview RPC emulation (see ../rpc.ts).
import "server-only";

import { Row, brazilDay, table, today } from "./shared";

export function previewApplicationRequestList(args: Row, scope: string | null) {
  const operator = args.p_operator === true,
    exporting = args.p_export === true;
  if (operator ? scope !== null : !scope || (args.p_store_id && args.p_store_id !== scope)) return null;
  const storeId = scope ?? args.p_store_id;
  const query = String(args.p_query ?? "").toLocaleLowerCase("pt-BR");
  const digits = query.replace(/\D/g, "");
  const phoneDigits = digits.replace(/^55([0-9]{10,11})$/, "$1");
  const includes = (value: unknown, term: string) =>
    String(value ?? "")
      .toLocaleLowerCase("pt-BR")
      .includes(term);
  const now = Date.now(),
    todayKey = today();
  const matched = table("applications")
    .filter(
      (row) =>
        (!storeId || row.store_id === storeId) &&
        (operator ||
          (args.p_management === "archived"
            ? row.archived_at
            : args.p_management === "discarded"
              ? row.discarded_at
              : !row.archived_at && !row.discarded_at)) &&
        (!args.p_author || row.created_by === args.p_author) &&
        (!args.p_from || brazilDay(row.created_at) >= String(args.p_from)) &&
        (!args.p_to || brazilDay(row.created_at) <= String(args.p_to)) &&
        (args.p_min == null || Number(row.proposed_sale_amount_cents) >= Number(args.p_min)) &&
        (args.p_max == null || Number(row.proposed_sale_amount_cents) <= Number(args.p_max)) &&
        (!Array.isArray(args.p_ids) || args.p_ids.includes(row.id)),
    )
    .map((row) => {
      const customer = table("customers").find((item) => item.id === row.customer_id && item.store_id === row.store_id);
      const store = table("stores").find((item) => item.id === row.store_id);
      const sale = table("sales").find((item) => item.application_id === row.id);
      const contract = table("sale_contracts").find((item) => item.sale_id === sale?.id);
      const assigned = operator ? table("application_assignments").find((item) => item.application_id === row.id) : undefined;
      const analyst = table("user_memberships").find((item) => item.user_id === assigned?.user_id);
      const approval =
        !operator && row.status === "approved"
          ? table("application_decisions")
              .filter((item) => item.application_id === row.id && item.action === "approved")
              .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))[0]
          : undefined;
      const status = String(row.status);
      const displayStatus = approval?.valid_until && String(approval.valid_until) < todayKey ? "expired" : status;
      return {
        row,
        status,
        displayStatus,
        customer,
        store,
        sale,
        contract,
        assigned,
        analyst,
        approval,
        waiting: Boolean(row.customer_waiting) && ["submitted", "in_review"].includes(status),
      };
    })
    .filter(
      (item) =>
        !query ||
        [item.customer?.full_name, item.row.protocol, operator ? item.store?.name : null].some((value) => includes(value, query)) ||
        (digits.length >= 3 && includes(item.customer?.cpf, digits)) ||
        (!operator && digits.length >= 8 && includes(item.customer?.phone, digits.slice(-8))) ||
        (operator &&
          /^[0-9()+. -]+$/.test(query) &&
          phoneDigits.length >= 8 &&
          String(item.customer?.phone ?? "")
            .replace(/\D/g, "")
            .includes(phoneDigits)),
    );
  const base = args.p_waiting ? matched.filter((item) => item.waiting) : matched;
  const counts: Record<string, number> = {};
  for (const item of base) counts[item.displayStatus] = (counts[item.displayStatus] ?? 0) + 1;
  const filtered = base.filter(
    (item) =>
      (!Array.isArray(args.p_statuses) || args.p_statuses.includes(item.displayStatus)) &&
      (!args.p_pending_contract || (item.status === "sale_completed" && item.contract?.status === "pending")),
  );
  filtered.sort((a, b) => {
    const recent = String(b.row.created_at).localeCompare(String(a.row.created_at));
    const order =
      args.p_order === "valor"
        ? Number(b.row.proposed_sale_amount_cents) - Number(a.row.proposed_sale_amount_cents)
        : args.p_order === "antigas"
          ? -recent
          : args.p_order === "cliente"
            ? String(a.customer?.full_name ?? "").localeCompare(String(b.customer?.full_name ?? ""), "pt-BR")
            : 0;
    return order || recent || String(a.row.id).localeCompare(String(b.row.id));
  });
  const page = exporting ? 1 : Math.min(Math.max(1, Math.ceil(filtered.length / 50)), Math.max(1, Number(args.p_page) || 1));
  const sent = operator && !exporting ? matched.filter((item) => item.status !== "draft" && item.row.submitted_at) : [];
  const daysAgo = (item: (typeof sent)[number]) => (now - Date.parse(String(item.row.submitted_at))) / 86_400_000;
  const recent = sent.filter((item) => daysAgo(item) >= 0 && daysAgo(item) <= 30);
  const previous = sent.filter((item) => daysAgo(item) > 30 && daysAgo(item) <= 60);
  const approved = (item: (typeof sent)[number]) => ["approved", "sale_completed"].includes(item.status);
  const stages = (items: typeof sent) => [
    items.length,
    items.filter(approved).length,
    items.filter((item) => item.contract?.status === "accepted").length,
    items.filter((item) => item.status === "sale_completed").length,
  ];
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

  return {
    data: {
      items: filtered.slice((page - 1) * 50, exporting ? 5000 : page * 50).map((item) => ({
        ...item.row,
        customer_name: item.customer?.full_name ?? null,
        cpf: item.customer?.cpf ?? null,
        store_name: item.store?.name ?? null,
        valid_until: item.approval?.valid_until ?? null,
        display_status: item.displayStatus,
        sale_status: item.sale?.status ?? null,
        entry_cents: item.sale?.entry_cents ?? null,
        entry_status: item.sale?.entry_status ?? null,
        entry_charge_method: item.sale?.entry_charge_method ?? null,
        contract_status: item.contract?.status ?? null,
        assigned_to: item.assigned?.user_id ?? null,
        analyst_name: item.analyst ? (item.analyst.display_name ?? "Operador") : null,
      })),
      page,
      count: filtered.length,
      status_counts: counts,
      waiting_count: matched.filter((item) => item.waiting).length,
      first_open_id: operator
        ? filtered.find((item) => ["submitted", "in_review", "needs_information"].includes(item.status))?.row.id
        : null,
      store_name: table("stores").find((item) => item.id === storeId)?.name ?? null,
      current_funnel: stages(recent),
      previous_funnel: stages(previous),
      daily,
      store_rates: [...rates.values()].sort((a, b) => b.sent - a.sent).slice(0, 10),
    },
  };
}
