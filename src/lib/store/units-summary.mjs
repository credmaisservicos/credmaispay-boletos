// Filters and totals of the consolidated units view (owner_units_summary). Days are America/Sao_Paulo calendar days.
const dayFormat = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" });
export const saoPauloDay = (now = new Date()) => dayFormat.format(now);
const MAX_SPAN_DAYS = 1830;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A real calendar day typed as AAAA-MM-DD (2026-02-30 is not one). */
export function parseDay(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) return null;
  const date = new Date(`${value}T12:00:00Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value ? null : value;
}
const addDays = (day, n) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const daysBetween = (from, to) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000);

/** Quick periods: this month so far, the previous calendar month, the last 30 days (today included). */
export function quickPeriods(today) {
  const monthStart = `${today.slice(0, 7)}-01`;
  const previousEnd = addDays(monthStart, -1);
  return [
    { key: "mes", label: "Este mês", from: monthStart, to: today },
    { key: "anterior", label: "Mês passado", from: `${previousEnd.slice(0, 7)}-01`, to: previousEnd },
    { key: "30d", label: "Últimos 30 dias", from: addDays(today, -29), to: today },
  ];
}

/**
 * URL filters (?unidade=&de=&ate=). Nothing typed is trusted: the unit must be a uuid, the days real, the range ordered
 * and at most five years. A bad period falls back to this month and says so (`invalid`), never to a silent empty result.
 */
export function readSummaryFilters(params, now = new Date()) {
  const today = saoPauloDay(now);
  const first = (value) => (Array.isArray(value) ? value[0] : value);
  const unit = UUID.test(first(params.unidade) ?? "") ? first(params.unidade).toLowerCase() : null;
  const [month] = quickPeriods(today);
  const fallback = (invalid) => ({ unit, from: month.from, to: month.to, today, invalid });
  const rawFrom = first(params.de) ?? "", rawTo = first(params.ate) ?? "";
  if (!rawFrom && !rawTo) return fallback(null);
  const from = rawFrom ? parseDay(rawFrom) : null, to = rawTo ? parseDay(rawTo) : null;
  if ((rawFrom && !from) || (rawTo && !to)) return fallback("Data inválida. Mostrando este mês.");
  const toDay = to ?? today, fromDay = from ?? addDays(toDay, -29);
  if (fromDay > toDay) return fallback("A data inicial é maior que a final. Mostrando este mês.");
  if (daysBetween(fromDay, toDay) > MAX_SPAN_DAYS) return fallback("O período máximo é de cinco anos. Mostrando este mês.");
  return { unit, from: fromDay, to: toDay, today, invalid: null };
}

/** Address that keeps the filters (links, form and "Tentar de novo"). */
export function summaryHref(filters, overrides = {}) {
  const next = { ...filters, ...overrides };
  const search = new URLSearchParams();
  if (next.unit) search.set("unidade", next.unit);
  search.set("de", next.from);
  search.set("ate", next.to);
  return `/unidades/resumo?${search}`;
}

const FIELDS = ["sales_count", "sales_cents", "sales_cancelled_count", "applications_waiting", "advances_open_count", "advances_open_cents", "advances_completed_count", "advances_completed_cents", "advances_review_count"];
/** Sum of the per-unit rows returned by the database (each already exact in cents); this only adds the units on screen. */
export function summaryTotals(rows) {
  return Object.fromEntries(FIELDS.map((key) => [key, rows.reduce((sum, row) => sum + Number(row[key] ?? 0), 0)]));
}

/** What each figure counts, shown on the screen so no number needs guessing. */
export const SUMMARY_DEFINITIONS = {
  sales: "Vendas concluídas no período, pela data da venda. Vendas canceladas não entram no valor.",
  waiting: "Propostas enviadas que a CredCompras ainda não decidiu. É a situação de agora, não depende do período.",
  open: "Antecipações em aprovação, liberadas ou sendo enviadas, situação de agora. É valor previsto, não saldo disponível.",
  completed: "Antecipações enviadas para a conta da loja, pela data em que o envio foi concluído.",
};

export const NETWORK_CATEGORIES = {
  solicitacoes: {
    propostas: { label: "Propostas", date: "Data de criação", statuses: {
      analysis: "Em análise ou na fila", submitted: "Aguardando análise", in_review: "Em análise",
      awaiting_signature: "Aprovadas aguardando aceite", approved: "Aprovada para concluir",
      draft: "Rascunho", needs_information: "Precisa de informação", rejected: "Recusada",
      expired: "Aprovação expirada", sale_completed: "Venda concluída", cancelled: "Cancelada",
    } },
    fichas: { label: "Fichas online", date: "Data de envio", statuses: {
      new: "Nova", opened: "Em atendimento", converted: "Virou solicitação", discarded: "Descartada",
    } },
    vendas: { label: "Vendas no crediário", date: "Data da venda", statuses: {
      completed: "Concluídas", active: "Ativa", paid: "Quitada", cancelled: "Cancelada",
    } },
    balcao: { label: "Vendas pagas no balcão", date: "Data do pagamento", statuses: {
      cash: "Dinheiro", pix: "Pix", debit_card: "Cartão de débito", credit_card: "Cartão de crédito",
    } },
    "pos-venda": { label: "Pós-venda", date: "Data de abertura ou registro", statuses: {
      open: "Aberto", reviewing: "Em análise", awaiting_customer: "Aguardando cliente", in_progress: "Em andamento",
      resolved: "Resolvido", rejected: "Recusado", cancelled: "Cancelado",
      delivery_scheduled: "Entrega agendada", delivered: "Entregue", exchange_requested: "Troca solicitada",
      return_requested: "Devolução solicitada", in_review: "Em revisão", sent_to_lab: "Enviado ao laboratório",
      ready_for_pickup: "Pronto para retirada", picked_up: "Retirado",
    } },
  },
  financeiro: {
    caixa: { label: "Caixa", date: "Data em que o pagamento foi registrado", statuses: {
      retail: "Pagamento direto à loja", entry: "Entrada recebida pela CredCompras",
      installment: "Parcela recebida pela CredCompras", agreement: "Parcela de acordo recebida pela CredCompras",
    } },
    antecipacoes: { label: "Antecipações", date: "Data do crédito para confirmadas e da geração para as demais", statuses: {
      awaiting_approval: "Em aprovação", pending: "Liberada", processing: "Em envio",
      completed: "Creditada", failed: "Em revisão", cancelled: "Cancelada",
    } },
    repasses: { label: "Repasses de entradas, parcelas e acordos", date: "Data do crédito para confirmados e da geração para os demais", statuses: {
      awaiting_approval: "Em aprovação", pending: "Liberado", processing: "Em envio",
      completed: "Creditado", failed: "Em revisão", cancelled: "Cancelado",
    } },
    mensalidades: { label: "Mensalidades e adesão", date: "Data de vencimento", statuses: {
      open: "Em aberto", overdue: "Em atraso", paid: "Paga", cancelled: "Cancelada",
    } },
  },
};

/**
 * @param {keyof typeof NETWORK_CATEGORIES} section
 * @param {Record<string, string | string[] | undefined>} params
 */
export function readNetworkFilters(section, params, now = new Date()) {
  const categories = /** @type {Record<string, {label: string, date: string, statuses: Record<string, string>}>} */ (NETWORK_CATEGORIES[section]);
  const rawCategory = typeof params.categoria === "string" ? params.categoria : "";
  const category = Object.hasOwn(categories, rawCategory) ? rawCategory : Object.keys(categories)[0];
  const rawStatus = typeof params.situacao === "string" ? params.situacao : "";
  const status = Object.hasOwn(categories[category].statuses, rawStatus) ? rawStatus : null;
  const rawPage = typeof params.pagina === "string" ? params.pagina : "";
  const page = /^\d{1,6}$/.test(rawPage) ? Math.max(1, Number(rawPage)) : 1;
  return { ...readSummaryFilters(params, now), category, status, page, invalidStatus: Boolean(rawStatus && !status) };
}

/**
 * @param {keyof typeof NETWORK_CATEGORIES} section
 * @param {ReturnType<typeof readSummaryFilters> & {category?: string, status?: string | null, page?: number}} filters
 * @param {Partial<ReturnType<typeof readNetworkFilters>>} [overrides]
 */
export function networkHref(section, filters, overrides = {}) {
  const next = { ...filters, ...overrides };
  const search = new URLSearchParams(summaryHref(next).split("?")[1]);
  if (next.category) search.set("categoria", next.category);
  if (next.status) search.set("situacao", next.status);
  if (next.page && next.page > 1) search.set("pagina", String(next.page));
  return `/unidades/${section}?${search}`;
}

const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
/** @param {{ store_id: string, sale_cents: string, retail_cents: string }[]} rows */
export function networkSalesRanking(rows) {
  const selected = rows.map((row) => ({ store_id: row.store_id, cents: BigInt(row.sale_cents) + BigInt(row.retail_cents) }))
    .filter((row) => row.cents > 0n)
    .sort((left, right) => left.cents === right.cents ? left.store_id.localeCompare(right.store_id) : left.cents > right.cents ? -1 : 1)
    .slice(0, 10);
  if (!selected.length) return [];
  const highest = selected[0].cents;
  return selected.map((row) => ({ store_id: row.store_id, value: Number(row.cents * 10_000n / highest), display: networkCents(row.cents) }));
}

/** @param {string | bigint} cents */
export function networkCents(cents) {
  const amount = BigInt(cents);
  const fraction = String(amount % 100n).padStart(2, "0");
  return brl.formatToParts(amount / 100n).map((part) => part.type === "fraction" ? fraction : part.value).join("");
}
