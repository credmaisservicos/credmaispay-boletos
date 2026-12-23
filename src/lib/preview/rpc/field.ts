// Part of the preview RPC emulation (see ../rpc.ts).
import "server-only";
import { PREVIEW_FIELD_ID } from "@/lib/preview/fixtures";
import { FIELD_ME, FIELD_SELLER_ID, Row, addDays, daysAgoIso, lower, pageOf, realStores, sum, table, today } from "./shared";

/** Street-team panel (`/rua`): fictitious coordinator with one seller, over the same fictitious customers and stores. */
export function fieldData(name: string, args: Record<string, unknown>): unknown {
  const day = today();
  const stores = realStores();
  const customers = table("customers");
  const sellerName = "Diego Ferreira Lopes";
  const ago = (days: number) => daysAgoIso(days);
  const contact = (id: number, kind: string, result: string, days: number) => ({
    id: `00000000-0000-4000-8009-00000000c${String(id).padStart(3, "0")}`,
    kind,
    result,
    created_at: ago(days),
  });
  const opportunity = (
    index: number,
    owner: "me" | "seller",
    stage: string,
    store: number,
    interest: string,
    returnOffset: number | null,
    contacts: ReturnType<typeof contact>[],
    extra: Row = {},
  ) => ({
    id: `00000000-0000-4000-8009-00000000b${String(index).padStart(3, "0")}`,
    owner_id: owner === "me" ? PREVIEW_FIELD_ID : FIELD_SELLER_ID,
    owner_name: owner === "me" ? FIELD_ME.name : sellerName,
    full_name: String(customers[index % customers.length].full_name),
    phone: `(11) 9${String(8100 + index * 137).padStart(4, "0")}-${String(2000 + index * 411).slice(0, 4)}`,
    store_slug: String(stores[store % stores.length].slug),
    interest,
    stage,
    return_on: returnOffset === null ? null : addDays(day, returnOffset),
    notes: "",
    pre_application_id: null,
    application_id: null,
    sale_status: null,
    contacts,
    ...extra,
  });
  const all = [
    opportunity(0, "me", "new", 0, "Geladeira frost free", -1, [contact(1, "call", "Pediu retorno no fim da tarde.", 3)], {
      notes: "Prefere ser chamada depois das 17h.",
    }),
    opportunity(1, "me", "contacted", 1, "Óculos de grau", 0, [
      contact(2, "visit", "Conheceu a loja e gostou das condições.", 5),
      contact(3, "call", "Vai conferir a renda e responder.", 1),
    ]),
    opportunity(2, "seller", "interested", 0, "Sofá retrátil", 3, [contact(4, "visit", "Pediu orçamento de dois modelos.", 2)]),
    opportunity(3, "seller", "new", 1, "Notebook", null, []),
    opportunity(4, "me", "closed", 0, "Fogão 5 bocas", null, [contact(5, "visit", "Ficha enviada à loja.", 12)], {
      pre_application_id: "00000000-0000-4000-8009-00000000d001",
      application_id: "00000000-0000-4000-8009-00000000d002",
      sale_status: "active",
    }),
    opportunity(5, "me", "lost", 1, "Guarda-roupa", null, [contact(6, "call", "Sem interesse no momento.", 20)]),
  ];
  const open = (item: { stage: string }) => item.stage !== "closed" && item.stage !== "lost";
  const alertsOf = (items: typeof all) => ({
    overdue: items.filter((item) => open(item) && item.return_on && item.return_on < day).length,
    today: items.filter((item) => open(item) && item.return_on === day).length,
    uncontacted: items.filter((item) => open(item) && item.contacts.length === 0).length,
  });
  const month = String(args.p_month ?? `${day.slice(0, 7)}-01`).slice(0, 7);
  const factor = month === day.slice(0, 7) ? 1 : 0.8;

  switch (name) {
    case "field_store_list":
      return stores.map((row) => ({ slug: row.slug, name: row.name, city: row.city, state: row.state, segment: row.segment }));
    case "field_commercial_page": {
      const query = lower(args.p_query),
        stage = String(args.p_stage ?? ""),
        owner = String(args.p_owner ?? ""),
        notice = String(args.p_notice ?? ""),
        until = args.p_until ? String(args.p_until) : "";
      const rows = all.filter(
        (item) =>
          (!args.p_agenda || (open(item) && item.return_on)) &&
          (!query || lower(item.full_name).includes(query) || lower(item.interest).includes(query)) &&
          (!stage || item.stage === stage) &&
          (!owner || item.owner_id === owner) &&
          (!notice ||
            (notice === "overdue"
              ? open(item) && item.return_on !== null && item.return_on < day
              : notice === "today"
                ? open(item) && item.return_on === day
                : open(item) && item.contacts.length === 0)) &&
          (!until || (item.return_on !== null && item.return_on <= until)),
      );
      const focused = all.find((item) => item.id === args.p_focus) ?? null;
      const history = focused ? focused.contacts : [];
      return {
        me: { id: PREVIEW_FIELD_ID, kind: FIELD_ME.kind },
        today: day,
        members: [{ id: FIELD_SELLER_ID, name: sellerName }],
        opportunities: pageOf(rows, args.p_page, 25),
        goals: [],
        count: rows.length,
        focused,
        history_count: history.length,
        history: pageOf(history as Row[], args.p_history_page, 10),
        alerts: alertsOf(all),
      };
    }
    case "field_goal_results": {
      const item = (id: string, who: string, base: number[], sales: number, overdue: number) => ({
        seller_id: id,
        name: who,
        visits: 20,
        opportunities: 8,
        conversions: 3,
        actual_visits: Math.round(base[0] * factor),
        actual_opportunities: Math.round(base[1] * factor),
        actual_conversions: Math.round(base[2] * factor),
        overdue,
        uncontacted_14d: id === PREVIEW_FIELD_ID ? 1 : 0,
        proposals: Math.round(base[3] * factor),
        sales: Math.round(sales * factor),
        sales_cents: Math.round(sales * factor) * 118_000,
      });
      return {
        month,
        me: { id: PREVIEW_FIELD_ID, kind: FIELD_ME.kind },
        members: [{ id: FIELD_SELLER_ID, name: sellerName }],
        items: [item(PREVIEW_FIELD_ID, FIELD_ME.name, [16, 6, 2, 4], 2, 1), item(FIELD_SELLER_ID, sellerName, [12, 5, 1, 2], 1, 0)],
      };
    }
    case "field_commission_statement": {
      const sales = table("sales");
      const line = (index: number, agent: "me" | "seller", kind: string, base: number, rate: number, status: string, days: number) => ({
        id: `00000000-0000-4000-8009-00000000e${String(index).padStart(3, "0")}`,
        sale_id: String(
          sales[index % Math.max(sales.length, 1)]?.id ?? `00000000-0000-4000-8009-00000000f${String(index).padStart(3, "0")}`,
        ),
        agent_id: agent === "me" ? PREVIEW_FIELD_ID : FIELD_SELLER_ID,
        agent_name: agent === "me" ? FIELD_ME.name : sellerName,
        kind,
        base_cents: base,
        rate_bps: rate,
        amount_cents: Math.round((base * rate) / 10_000),
        status,
        created_at: ago(days),
        paid_at: status === "paid" ? ago(days - 2) : null,
      });
      const lines = [
        line(0, "me", "sale", 118_000, 300, "pending", 2),
        line(1, "me", "override", 236_000, 100, "pending", 4),
        line(2, "seller", "sale", 150_000, 250, "pending", 6),
        line(3, "me", "sale", 98_000, 300, "paid", 20),
        line(4, "seller", "sale", 120_000, 250, "cancelled", 24),
      ];
      const status = String(args.p_status ?? ""),
        agent = args.p_agent ? String(args.p_agent) : "";
      const rows = lines.filter((row) => (!status || row.status === status) && (!agent || row.agent_id === agent));
      const total = (key: string) => sum(rows.filter((row) => row.status === key).map((row) => row.amount_cents));
      return {
        count: rows.length,
        pending_cents: total("pending"),
        paid_cents: total("paid"),
        cancelled_cents: total("cancelled"),
        items: pageOf(rows, args.p_page, 25),
        agents: [
          { id: PREVIEW_FIELD_ID, name: FIELD_ME.name },
          { id: FIELD_SELLER_ID, name: sellerName },
        ],
      };
    }
    case "field_panel": {
      const sale = Number(table("sales")[0]?.sale_amount_cents ?? 118_000);
      return {
        me: { name: FIELD_ME.name, kind: FIELD_ME.kind, rate_bps: 300, override_bps: 100, seller_rate_bps: 250 },
        team: [
          {
            id: FIELD_SELLER_ID,
            name: sellerName,
            phone: "(11) 98888-7766",
            active: true,
            rate_bps: 250,
            forms_month: 5,
            sales_month: 1,
            sales_month_cents: sale,
          },
        ],
        forms: [
          {
            id: "00000000-0000-4000-8009-00000000a001",
            created_at: ago(1),
            name: String(customers[0].full_name),
            store: String(stores[0].name),
            agent: sellerName,
            amount_cents: null,
            pre_status: "new",
            application_status: null,
            sale_cents: null,
            sale_status: null,
          },
          {
            id: "00000000-0000-4000-8009-00000000a002",
            created_at: ago(5),
            name: String(customers[2].full_name),
            store: String(stores[1 % stores.length].name),
            agent: FIELD_ME.name,
            amount_cents: 180_000,
            pre_status: "converted",
            application_status: "approved",
            sale_cents: null,
            sale_status: null,
          },
          {
            id: "00000000-0000-4000-8009-00000000a003",
            created_at: ago(12),
            name: String(customers[4].full_name),
            store: String(stores[0].name),
            agent: FIELD_ME.name,
            amount_cents: sale,
            pre_status: "converted",
            application_status: "approved",
            sale_cents: sale,
            sale_status: "active",
          },
        ],
        late: [
          {
            customer: String(customers[1].full_name),
            phone: "(11) 97777-1234",
            store: String(stores[0].name),
            agent: sellerName,
            days: 9,
            count: 1,
            amount_cents: 18_500,
          },
        ],
        commission: { pending_cents: 3_540 + 2_360 + 3_750, month_cents: 3_540 + 2_360 + 3_750 + 2_940, paid_cents: 2_940 },
      };
    }
    // Same sample forms as the panel; the real RPC pages them.
    case "field_forms_page":
      return (fieldData("field_panel", args) as { forms: unknown[] }).forms;
    default:
      return undefined;
  }
}
