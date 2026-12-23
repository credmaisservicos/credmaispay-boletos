import type { ReactNode } from "react";
import { requireOperator } from "@/lib/operator/context";
import { addDays, daysSince, monthBefore } from "@/lib/ui/dates";
import { formatCents, formatDay, todayInBrazil } from "@/lib/ui/labels";
import type { MonthRow } from "@/lib/queries/reports";

export const RedeHead = ({
  title,
  description,
  eyebrow,
  actions,
}: {
  title: string;
  description?: ReactNode;
  eyebrow?: ReactNode;
  actions?: ReactNode;
}) => (
  <header className="screen-head">
    <div className="titles">
      {eyebrow && <div className="small muted">{eyebrow}</div>}
      <h1>{title}</h1>
      {description && <p className="lede">{description}</p>}
    </div>
    {actions && <div className="head-actions">{actions}</div>}
  </header>
);

export const RedeMetrics = ({ children }: { children: ReactNode }) => <div className="metrics">{children}</div>;

export const RedeMetric = ({ label, value, note, tone }: { label: string; value: ReactNode; note?: ReactNode; tone?: "attn" | "risk" }) => (
  <article className={`metric${tone ? ` ${tone}` : ""}`}>
    <div className="m-label">{label}</div>
    <div className="m-value">{value}</div>
    {note && <div className="m-note">{note}</div>}
  </article>
);

export type StoreRow = {
  store_id: string;
  store_name: string;
  store_active: boolean;
  applications: number;
  approved: number;
  rejected: number;
  cancelled: number;
  avg_review_minutes: number | null;
  sales: number;
  sold_cents: number;
  received_cents: number;
  credmais_share_cents: number;
  open_cents: number;
  overdue_cents: number;
  payout_pending_cents: number;
  payout_completed_cents: number;
};

export const PERIODS = [
  { key: "30", label: "30 dias", days: 30 },
  { key: "90", label: "90 dias", days: 90 },
  { key: "365", label: "12 meses", days: 365 },
] as const;

export const percent = (part: number, total: number) =>
  total ? `${(Math.round((part / total) * 1000) / 10).toLocaleString("pt-BR")}%` : "—";

export const minutes = (value: number | null) =>
  value == null ? "—" : value < 60 ? `${Math.round(value)} min` : `${(Math.round(value / 6) / 10).toLocaleString("pt-BR")} h`;

export const integer = new Intl.NumberFormat("pt-BR");

export async function loadDashboardView({
  searchParams,
}: {
  searchParams: Promise<{ periodo?: string; desde?: string; q?: string; pagina?: string; ordem?: string; direcao?: string }>;
}) {
  const { client, membership } = await requireOperator();
  const params = await searchParams;
  const today = todayInBrazil();
  const customStart = typeof params.desde === "string" ? params.desde : "";
  const customDays = daysSince(customStart, today);
  const period = customDays
    ? { key: "custom", label: `Desde ${formatDay(customStart)}`, days: customDays }
    : (PERIODS.find((item) => item.key === params.periodo) ?? PERIODS[0]);
  const since = addDays(today, -period.days);
  const previousSince = addDays(since, -period.days);
  const head = { count: "exact" as const, head: true };
  const [
    { data, error },
    { data: wider, error: comparisonError },
    { data: reviewTimes, error: reviewError },
    { data: team, error: teamError },
    { data: series, error: seriesError },
    { data: reconciliation, error: reconciliationError },
    payments,
    periodFinancial,
    submitted,
    waiting,
    documents,
    support,
    customerSupport,
    payouts,
    advancesWaiting,
    recent,
  ] = await Promise.all([
    client.rpc("operator_dashboard", { p_since: since }),
    client.rpc("operator_dashboard", { p_since: previousSince }),
    client.rpc("operator_review_times", { p_since: since }),
    client.rpc("operator_team"),
    client.rpc("operator_monthly_series", { p_months: 12, p_store_id: null }),
    client.rpc("operator_reconciliation_summary"),
    client.rpc("financial_report", { p_from: `${monthBefore(today, 11)}-01`, p_to: today }),
    client.rpc("financial_report", { p_from: since, p_to: today }),
    client.from("applications").select("id", head).eq("status", "submitted"),
    client.from("applications").select("id", head).eq("status", "submitted").eq("customer_waiting", true),
    client.from("applications").select("id", head).eq("status", "needs_information"),
    client.from("support_tickets").select("id", head).eq("status", "open"),
    client.from("customer_requests").select("id", head).eq("status", "open"),
    client.from("store_payouts").select("id", head).eq("status", "failed"),
    client.from("store_payouts").select("id", head).eq("source", "advance").eq("status", "awaiting_approval"),
    client
      .from("applications")
      .select("id, protocol, store_id, proposed_sale_amount_cents, submitted_at, customer_waiting")
      .eq("status", "submitted")
      .order("customer_waiting", { ascending: false })
      .order("submitted_at")
      .limit(6),
  ]);

  const rows = ((data ?? []) as StoreRow[]).map(
    (row) =>
      Object.fromEntries(
        Object.entries(row).map(([key, value]) => [
          key,
          typeof value === "string" && /_cents$|^(applications|approved|rejected|cancelled|sales)$/.test(key) ? Number(value) : value,
        ]),
      ) as StoreRow,
  );
  const total = (key: keyof StoreRow) => rows.reduce((sum, row) => sum + Number(row[key] ?? 0), 0);
  const totalFrom = (source: unknown, key: keyof StoreRow) =>
    ((source ?? []) as StoreRow[]).reduce((sum, row) => sum + Number(row[key] ?? 0), 0);
  const delta = (key: keyof StoreRow, money = false) => {
    if (comparisonError) return "Comparação indisponível";
    const previous = totalFrom(wider, key) - total(key);
    const difference = total(key) - previous;
    if (!previous && !total(key)) return "Sem movimento nos dois períodos";
    return `${difference >= 0 ? "+" : "−"}${money ? formatCents(Math.abs(difference)) : integer.format(Math.abs(difference))} vs. período anterior`;
  };
  const role = membership.operator_role;
  const storeName = new Map(rows.map((row) => [row.store_id, row.store_name]));
  const open = total("open_cents");
  const overdue = total("overdue_cents");
  const sales = total("sales");
  const approved = total("approved");
  const received = total("applications");
  const decided = approved + total("rejected");
  const exceptions = ((reconciliation ?? []) as { item_count: number; amount_cents: number }[]).reduce(
    (sum, row) => ({ count: sum.count + Number(row.item_count), amount: sum.amount + Number(row.amount_cents) }),
    { count: 0, amount: 0 },
  );
  const reviewRows = (reviewTimes ?? []) as { operator_id: string; decisions: number; avg_minutes: number | null }[];
  const operatorEmail = new Map(((team ?? []) as { user_id: string; email: string }[]).map((row) => [row.user_id, row.email]));
  const operatorRows = reviewRows.map((row) => ({
    id: row.operator_id,
    name: operatorEmail.get(row.operator_id) ?? "Operador",
    count: Number(row.decisions),
    avg: row.avg_minutes == null ? null : Number(row.avg_minutes),
  }));
  const receivedByMonth = new Map(
    ((payments.data ?? []) as MonthRow[]).map((row) => [
      row.month.slice(0, 7),
      Number(row.entries_received_cents) + Number(row.installments_received_cents),
    ]),
  );
  const periodReceived = periodFinancial.error
    ? null
    : ((periodFinancial.data ?? []) as MonthRow[]).reduce(
        (sum, row) => sum + Number(row.entries_received_cents) + Number(row.installments_received_cents),
        0,
      );
  const monthRows = ((series ?? []) as { month: string; approved: number; rejected: number; sold_cents: number }[]).map((row) => ({
    key: row.month.slice(0, 7),
    label: new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" }).format(
      new Date(`${row.month.slice(0, 10)}T12:00:00Z`),
    ),
    sold: Number(row.sold_cents),
    received: receivedByMonth.get(row.month.slice(0, 7)),
    approved: Number(row.approved),
    rejected: Number(row.rejected),
  }));
  const periodsWithSales = rows.filter((row) => row.avg_review_minutes !== null && row.applications > 0);
  const avgReview = periodsWithSales.length
    ? periodsWithSales.reduce((sum, row) => sum + Number(row.avg_review_minutes) * row.applications, 0) /
      periodsWithSales.reduce((sum, row) => sum + row.applications, 0)
    : null;
  const normalized = (value: string) =>
    value
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLocaleLowerCase("pt-BR");
  const search = typeof params.q === "string" ? params.q.trim().slice(0, 100) : "";
  const sorts: Record<string, (row: StoreRow) => number> = {
    vendido: (row) => row.sold_cents,
    recebido: (row) => row.received_cents,
    aberto: (row) => row.open_cents,
    vencido: (row) => row.overdue_cents,
    aprovacao: (row) => (row.approved + row.rejected ? row.approved / (row.approved + row.rejected) : -1),
  };
  const order = typeof params.ordem === "string" && Object.hasOwn(sorts, params.ordem) ? params.ordem : "";
  const direction = params.direcao === "asc" ? "asc" : "desc";
  const sortState = (key: string) => (order === key ? (direction === "asc" ? "ascending" : "descending") : undefined);
  const matched = rows.filter((row) => normalized(row.store_name).includes(normalized(search)));
  const filtered = order ? [...matched].sort((a, b) => (direction === "asc" ? 1 : -1) * (sorts[order](a) - sorts[order](b))) : matched;
  const pages = Math.max(1, Math.ceil(filtered.length / 20));
  const page = Math.min(
    pages,
    typeof params.pagina === "string" && /^\d{1,5}$/.test(params.pagina) ? Math.max(1, Number(params.pagina)) : 1,
  );
  const visible = filtered.slice((page - 1) * 20, page * 20);
  const periodQuery: Record<string, string> = customDays ? { desde: customStart } : { periodo: period.key };
  const query = { ...periodQuery, ...(search ? { q: search } : {}), ...(order ? { ordem: order, direcao: direction } : {}) };
  const pageHref = (next: number) => `/operador/painel?${new URLSearchParams({ ...query, pagina: String(next) })}#lojas`;
  const sortHref = (key: string) =>
    `/operador/painel?${new URLSearchParams({ ...periodQuery, ...(search ? { q: search } : {}), ordem: key, direcao: order === key && direction === "desc" ? "asc" : "desc" })}#lojas`;
  const failed = [
    [submitted, "fila"],
    [waiting, "clientes na loja"],
    [documents, "documentos pendentes"],
    [support, "suporte das lojas"],
    [customerSupport, "atendimento dos clientes"],
    [payouts, "falhas de antecipação"],
    [advancesWaiting, "antecipações a aprovar"],
    [periodFinancial, "resultado financeiro"],
  ].flatMap(([result, label]) => ((result as { error?: unknown }).error ? [label] : []));
  const priorities = [
    { href: "/operador/fila?filtro=na-loja", label: "Clientes esperando na loja", result: waiting },
    { href: "/operador/fila?filtro=aguardando", label: "Aguardando primeira análise", result: submitted },
    { href: "/operador/fila?filtro=informacao", label: "Aguardando informações da loja", result: documents },
    { href: "/operador/repasses?filtro=falhas", label: "Antecipações com falha", result: payouts },
    { href: "/operador/repasses", label: "Antecipações a aprovar", result: advancesWaiting },
    { href: "/operador/caixa", label: "Atendimentos sem resposta", result: null },
  ];
  const recentError = recent.error;
  const recentRows = recent.data ?? [];
  return {
    searchParams,
    client,
    membership,
    params,
    today,
    customStart,
    customDays,
    period,
    since,
    previousSince,
    head,
    data,
    error,
    wider,
    comparisonError,
    reviewTimes,
    reviewError,
    team,
    teamError,
    series,
    seriesError,
    reconciliation,
    reconciliationError,
    payments,
    periodFinancial,
    submitted,
    waiting,
    documents,
    support,
    customerSupport,
    payouts,
    advancesWaiting,
    recent,
    rows,
    total,
    totalFrom,
    delta,
    role,
    storeName,
    open,
    overdue,
    sales,
    approved,
    received,
    decided,
    exceptions,
    reviewRows,
    operatorEmail,
    operatorRows,
    receivedByMonth,
    periodReceived,
    monthRows,
    periodsWithSales,
    avgReview,
    normalized,
    search,
    sorts,
    order,
    direction,
    sortState,
    matched,
    filtered,
    pages,
    page,
    visible,
    periodQuery,
    query,
    pageHref,
    sortHref,
    failed,
    priorities,
    recentError,
    recentRows,
  };
}

export type DashboardView = Exclude<Awaited<ReturnType<typeof loadDashboardView>>, { early: unknown }>;
