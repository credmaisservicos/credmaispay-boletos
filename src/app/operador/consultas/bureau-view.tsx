import { loadBureauCatalog } from "@/lib/bureau/run";
import { BUREAU_STATUS, maskDocument } from "@/lib/bureau/items";
import { openDocument } from "@/lib/security/document-ref.mjs";
import { loadOperatorStoreOptions } from "@/lib/queries/operator-stores";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { formatDateTime } from "@/lib/ui/labels";
import { positivePage } from "@/components/list-pagination";
import { Icon } from "@/components/op/icon";

export const OpIcon = Icon;

export const one = <T,>(value: T | T[] | null) => (Array.isArray(value) ? (value[0] ?? null) : value);

export const CONSULT_ERRORS: Record<string, string> = {
  indisponivel: "Consulta indisponível: a chave do birô não está configurada.",
  consentimento_obrigatorio: "Marque a confirmação de finalidade legítima (LGPD).",
  finalidade_obrigatoria: "Escolha a finalidade da consulta.",
  finalidade_invalida: "Escolha uma das finalidades disponíveis.",
  request_nonce_obrigatorio: "O formulário expirou. Recarregue a página antes de tentar novamente.",
  nonce_reutilizada: "O formulário mudou após o envio. Recarregue a página antes de tentar novamente.",
  request_nonce_indisponivel: "Não foi possível confirmar o envio. Recarregue a página e tente novamente.",
  documento_invalido: "CPF ou CNPJ inválido. Confira os números.",
  itens_invalidos: "Escolha itens válidos para este documento.",
  cep_obrigatorio: "Um dos itens escolhidos precisa do CEP do consultado.",
  cep_invalido: "CEP inválido.",
  falha: "Não foi possível iniciar a consulta.",
};

export const CATALOG: Record<string, string> = {
  updated: "Preços atualizados pelo catálogo do provedor.",
  fresh: "Preços já estavam atualizados.",
  not_configured: "Chave do provedor não configurada.",
  failed: "Não foi possível ler o catálogo agora.",
};

export const DEFAULT_LOW_BALANCE_CENTS = 3000;

export const STORE_PAGE_SIZE = 24;

export const clock = () => Date.now();

export const dayOf = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(iso));

export const badgeTone = (status: string): "neutral" | "info" | "success" | "warning" | "danger" =>
  status === "concluido" ? "success" : status === "erro" ? "danger" : status === "processando" ? "info" : "warning";

export async function loadBureauView({
  searchParams,
}: {
  searchParams: Promise<{
    mes?: string;
    loja?: string;
    origem?: string;
    erro?: string;
    ajuste?: string;
    catalogo?: string;
    documento?: string;
    ref?: string;
    pagina?: string;
    loja_pagina?: string;
    q?: string;
  }>;
}) {
  const { client, membership } = await requireOperator();
  const isAdmin = operatorCan(membership.operator_role, "admin");
  const canConsult = operatorCan(membership.operator_role, "credit");
  const params = await searchParams;
  const month = /^\d{4}-\d{2}$/.test(params.mes ?? "")
    ? params.mes!
    : new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date()).slice(0, 7);
  const storeFilter = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(params.loja ?? "") ? params.loja! : "";
  const origin = params.origem === "store" || params.origem === "operator" ? params.origem : "";
  const [year, monthNumber] = month.split("-").map(Number);
  const from = new Date(Date.UTC(year, monthNumber - 1, 1, 3)).toISOString();
  const to = new Date(Date.UTC(year, monthNumber, 1, 3)).toISOString();
  const initialDocument = (openDocument(params.ref) ?? params.documento ?? "")
    .toUpperCase()
    .replace(/[^0-9A-Z]/g, "")
    .slice(0, 14);
  const checkable = canConsult && (initialDocument.length === 11 || initialDocument.length === 14);
  const page = positivePage(params.pagina);
  const storePage = positivePage(params.loja_pagina);
  const query = (params.q ?? "").trim().slice(0, 100);
  const monthLabel = new Intl.DateTimeFormat("pt-BR", { month: "long", timeZone: "UTC" }).format(new Date(`${month}-15T12:00:00Z`));
  const pageSize = 50;
  const consultations = (count?: "exact") =>
    client
      .from("bureau_consultations")
      .select(
        "id, source, store_id, document, document_type, items, status, provider_cost_cents, charged_cents, refunded_cents, created_at, application_id, stores(name)",
        { count },
      )
      .gte("created_at", from)
      .lt("created_at", to)
      .order("created_at", { ascending: false })
      .order("id")
      .match({ ...(storeFilter ? { store_id: storeFilter } : {}), ...(origin ? { source: origin } : {}) });
  // shortcut: exportação e gráficos carregam uma amostra de até 1.000 linhas.
  const [
    { data: history, count: historyCount, error: historyError },
    { data: rows, error: sampleError },
    { data: balances, error: balanceError },
    { data: stores, error: storesError },
    { data: totals, error: totalsError },
    catalog,
    { data: sales, count: saleCount, error: salesError },
    recentResult,
  ] = await Promise.all([
    consultations("exact").range((page - 1) * pageSize, page * pageSize - 1),
    consultations().limit(1000),
    client
      .from("store_credit_balances")
      .select("store_id, balance_cents, low_balance_cents, stores(name)")
      .order("balance_cents", { ascending: false }),
    loadOperatorStoreOptions(client),
    client
      .rpc("bureau_period_summary", { p_from: from, p_to: to })
      .maybeSingle<{ charged_cents: number; store_cost_cents: number; operator_cost_cents: number }>(),
    canConsult ? loadBureauCatalog(client) : Promise.resolve(null),
    origin === "operator"
      ? Promise.resolve({ data: [], count: 0, error: null })
      : client
          .from("sales")
          .select("store_id", { count: "exact" })
          .neq("status", "cancelled")
          .gte("created_at", from)
          .lt("created_at", to)
          .match(storeFilter ? { store_id: storeFilter } : {})
          .limit(5000),
    checkable
      ? client
          .from("bureau_consultations")
          .select("id, created_at")
          .eq("document", initialDocument)
          .eq("status", "concluido")
          .gte("created_at", new Date(clock() - 30 * 86_400_000).toISOString())
          .order("created_at", { ascending: false })
          .limit(1)
      : Promise.resolve({ data: null }),
  ]);
  const list = rows ?? [];
  const fullSample = !sampleError && historyCount === list.length;
  const completeCost = fullSample && !salesError && saleCount === (sales?.length ?? 0);
  const emptyPage = page > 1 && (historyError?.code === "PGRST103" || (!historyError && !history?.length));
  const charged = Number(totals?.charged_cents ?? 0),
    storeCost = Number(totals?.store_cost_cents ?? 0),
    operatorCost = Number(totals?.operator_cost_cents ?? 0);
  const storeNames = new Map((stores ?? []).map((store) => [store.id, store.name]));
  const reusable = recentResult.data?.[0] ?? null;
  const reuseUnavailable = "error" in recentResult && Boolean(recentResult.error);
  const reusableDays = reusable ? Math.max(0, Math.floor((clock() - Date.parse(reusable.created_at)) / 86_400_000)) : 0;
  const dayCount = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  const perDay = new Map<string, number>();
  for (const row of list) perDay.set(dayOf(row.created_at), (perDay.get(dayOf(row.created_at)) ?? 0) + 1);
  const series = Array.from({ length: dayCount }, (_, index) => perDay.get(`${month}-${String(index + 1).padStart(2, "0")}`) ?? 0);
  const top = Math.max(1, ...series);
  const points = series
    .map((value, index) => `${Math.round((index / Math.max(1, dayCount - 1)) * 600)},${Math.round(146 - (value / top) * 130)}`)
    .join(" ");
  const perStore = new Map<string, { name: string; consults: number; cost: number; sales: number }>();
  const slot = (id: string, name: string) => {
    const current = perStore.get(id) ?? { name, consults: 0, cost: 0, sales: 0 };
    perStore.set(id, current);
    return current;
  };
  for (const row of list)
    if (row.source === "store" && row.store_id) {
      const entry = slot(
        row.store_id,
        one(row.stores as { name: string } | { name: string }[] | null)?.name ?? storeNames.get(row.store_id) ?? "Loja",
      );
      entry.consults += 1;
      entry.cost += Number(row.provider_cost_cents ?? 0);
    }
  for (const sale of sales ?? []) if (perStore.has(sale.store_id)) perStore.get(sale.store_id)!.sales += 1;
  const costRows = [...perStore.entries()].sort((a, b) => b[1].cost - a[1].cost).slice(0, 12);
  const balanceOf = new Map((balances ?? []).map((row) => [row.store_id, Number(row.balance_cents)]));
  const walletStores = [...(stores ?? [])].sort(
    (a, b) => Number(balanceOf.has(b.id)) - Number(balanceOf.has(a.id)) || (balanceOf.get(b.id) ?? 0) - (balanceOf.get(a.id) ?? 0),
  );
  const limitOf = new Map((balances ?? []).map((row) => [row.store_id, Number(row.low_balance_cents)]));
  const lowLimit = (id: string) => limitOf.get(id) ?? DEFAULT_LOW_BALANCE_CENTS;
  const consultsOf = (id: string) => perStore.get(id)?.consults ?? 0;
  const lowCount = [...balanceOf].filter(([id, value]) => value < lowLimit(id)).length;
  const monthQuery = (extra: Record<string, string>) =>
    `/operador/consultas?${new URLSearchParams({ mes: month, ...(storeFilter ? { loja: storeFilter } : {}), ...extra })}#cs-historico`;
  const historyHref = (next: number) =>
    monthQuery({ ...(origin ? { origem: origin } : {}), ...(next > 1 ? { pagina: String(next) } : {}) });
  const csvRows = [
    ["Data", "Origem", "Loja", "Documento", "Itens", "Custo (R$)", "Cobrado (R$)", "Situação"],
    ...list.map((row) => [
      formatDateTime(row.created_at),
      row.source === "store" ? "Loja" : row.application_id ? "Análise" : "Avulsa",
      one(row.stores as { name: string } | { name: string }[] | null)?.name ?? "",
      `${row.document_type.toUpperCase()} ${maskDocument(row.document)}`,
      row.items.join(", "),
      row.provider_cost_cents == null ? "" : (Number(row.provider_cost_cents) / 100).toFixed(2).replace(".", ","),
      row.source === "store" ? ((Number(row.charged_cents) - Number(row.refunded_cents)) / 100).toFixed(2).replace(".", ",") : "",
      (BUREAU_STATUS[row.status] ?? [row.status])[0],
    ]),
  ];
  const filteredWalletStores = walletStores.filter(
    (store) => !query || store.name.toLocaleLowerCase("pt-BR").includes(query.toLocaleLowerCase("pt-BR")),
  );
  const storeTotal = filteredWalletStores.length;
  const storePageCount = Math.max(1, Math.ceil(storeTotal / STORE_PAGE_SIZE));
  const currentStorePage = Math.min(storePage, storePageCount);
  const visibleWalletStores = filteredWalletStores.slice((currentStorePage - 1) * STORE_PAGE_SIZE, currentStorePage * STORE_PAGE_SIZE);
  const storePageHref = (next: number) => {
    const search = new URLSearchParams({ mes: month });
    if (query) search.set("q", query);
    if (next > 1) search.set("loja_pagina", String(next));
    return `/operador/consultas?${search}`;
  };
  const totalConsultas = historyCount == null ? null : historyCount;
  const costPerConsult = totalConsultas && totalConsultas > 0 && totals && !totalsError ? Math.round(storeCost / totalConsultas) : null;
  return {
    searchParams,
    client,
    membership,
    isAdmin,
    canConsult,
    params,
    month,
    storeFilter,
    origin,
    year,
    monthNumber,
    from,
    to,
    initialDocument,
    checkable,
    page,
    storePage,
    query,
    monthLabel,
    pageSize,
    consultations,
    history,
    historyCount,
    historyError,
    rows,
    sampleError,
    balances,
    balanceError,
    stores,
    storesError,
    totals,
    totalsError,
    catalog,
    sales,
    saleCount,
    salesError,
    recentResult,
    list,
    fullSample,
    completeCost,
    emptyPage,
    charged,
    storeCost,
    operatorCost,
    storeNames,
    reusable,
    reuseUnavailable,
    reusableDays,
    dayCount,
    perDay,
    series,
    top,
    points,
    perStore,
    slot,
    costRows,
    balanceOf,
    walletStores,
    limitOf,
    lowLimit,
    consultsOf,
    lowCount,
    monthQuery,
    historyHref,
    csvRows,
    filteredWalletStores,
    storeTotal,
    storePageCount,
    currentStorePage,
    visibleWalletStores,
    storePageHref,
    totalConsultas,
    costPerConsult,
  };
}

export type BureauView = Exclude<Awaited<ReturnType<typeof loadBureauView>>, { early: unknown }>;
