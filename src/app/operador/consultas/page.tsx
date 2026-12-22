import Link from "next/link";
import { randomUUID } from "node:crypto";
import { RefreshCw } from "lucide-react";
import { adjustStoreCredit, refreshBureauCatalog } from "@/app/actions/bureau";
import { BureauConsultForm } from "@/components/bureau/consult-form";
import { AdminCsvButton } from "@/components/operator/admin-csv-button";
import {
  AdminAlert,
  AdminBadge,
  AdminEmpty,
  AdminHeading,
  AdminMetric,
  AdminMetrics,
  AdminPagination,
  AdminPanel,
  AdminScreen,
  AdminTable,
} from "@/components/operator/admin-ui";
import { AdminSubmit } from "@/components/operator/admin-form-controls";
import { loadBureauCatalog } from "@/lib/bureau/run";
import { BUREAU_STATUS, maskDocument } from "@/lib/bureau/items";
import { openDocument } from "@/lib/security/document-ref.mjs";
import { loadOperatorStoreOptions } from "@/lib/queries/operator-stores";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { formatCents, formatDateTime } from "@/lib/ui/labels";
import { positivePage } from "@/components/list-pagination";
import { Icon } from "@/components/op/icon";

// The bureau page is also rendered by server-side projections that do not
// provide the shared icon registry. Keep the decorative icon optional there.
const OpIcon = Icon;

const one = <T,>(value: T | T[] | null) => (Array.isArray(value) ? (value[0] ?? null) : value);
const CONSULT_ERRORS: Record<string, string> = {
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
const CATALOG: Record<string, string> = {
  updated: "Preços atualizados pelo catálogo do provedor.",
  fresh: "Preços já estavam atualizados.",
  not_configured: "Chave do provedor não configurada.",
  failed: "Não foi possível ler o catálogo agora.",
};
const DEFAULT_LOW_BALANCE_CENTS = 3000;
const STORE_PAGE_SIZE = 24;
const clock = () => Date.now();
const dayOf = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(iso));
const badgeTone = (status: string): "neutral" | "info" | "success" | "warning" | "danger" =>
  status === "concluido" ? "success" : status === "erro" ? "danger" : status === "processando" ? "info" : "warning";

export default async function OperatorBureauPage({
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

  return (
    <AdminScreen>
      <AdminHeading
        eyebrow="Operação · crédito"
        title="Consultas de crédito"
        description="Quanto cada loja gastou consultando CPFs e quanto ainda tem de saldo."
        actions={
          <details className="op-menu">
            <summary className="a2-button is-secondary">Mais</summary>
            <div className="menu">
              <Link href="#nova-consulta">Nova consulta</Link>
              <Link href="#cs-historico">Histórico de consultas</Link>
              <Link href="#cs-custos">Custos e vendas</Link>
              <Link href="/operador/configuracoes/consultas">Preços e pacotes</Link>
              {isAdmin && (
                <form action={refreshBureauCatalog}>
                  <button type="submit">
                    <RefreshCw size={14} aria-hidden="true" />
                    Atualizar catálogo
                  </button>
                </form>
              )}
            </div>
          </details>
        }
      />
      <AdminMetrics>
        <AdminMetric
          label="Custo por consulta"
          value={costPerConsult == null ? "—" : formatCents(costPerConsult)}
          hint="bureau de crédito, por CPF consultado"
        />
        <AdminMetric
          label={`Consultas em ${monthLabel}`}
          value={totalConsultas == null ? "—" : totalConsultas.toLocaleString("pt-BR")}
          hint="nas lojas listadas abaixo"
        />
        <AdminMetric
          label={`Gasto em ${monthLabel}`}
          value={totalsError || !totals ? "—" : formatCents(storeCost + operatorCost)}
          hint="todas as origens"
        />
        <AdminMetric
          label="Lojas com saldo baixo"
          value={balanceError || storesError ? "—" : lowCount}
          hint={lowCount ? "abaixo do limite configurado" : "nenhuma abaixo do limite"}
        />
      </AdminMetrics>
      {params.catalogo && (
        <AdminAlert tone={params.catalogo === "failed" || params.catalogo === "not_configured" ? "warning" : "success"}>
          {CATALOG[params.catalogo] ?? CATALOG.failed}
        </AdminAlert>
      )}
      {params.ajuste && <AdminAlert tone="success">Ajuste de saldo registrado.</AdminAlert>}
      {params.erro && !CONSULT_ERRORS[params.erro] && (
        <AdminAlert tone="danger">
          {params.erro === "ajuste-saldo"
            ? "O ajuste deixaria o saldo negativo."
            : "Confira a loja, o valor (ex.: 50,00 ou -50,00) e o motivo (3 a 300 caracteres)."}
        </AdminAlert>
      )}

      <div className="card">
        <div className="toolbar">
          <form className="search-box" method="get" action="/operador/consultas">
            <OpIcon name="search" size={15} />
            <input className="input" name="q" defaultValue={query} placeholder="Buscar loja" />
            {month && <input type="hidden" name="mes" value={month} />}
          </form>
          <span style={{ flex: 1 }} />
        </div>
        {visibleWalletStores.length === 0 ? (
          <AdminEmpty title="Nenhuma loja com essa busca" description="Confira o nome e tente de novo." />
        ) : (
          <div className="table-wrap">
            <table className="tbl">
              <caption className="screen-reader-only">Saldo e consultas por loja</caption>
              <thead>
                <tr>
                  <th className="check-cell">
                    <span className="screen-reader-only">Selecionar</span>
                  </th>
                  <th>Loja</th>
                  <th className="r">Consultas no mês</th>
                  <th className="r">Gasto no mês</th>
                  <th className="r">Saldo</th>
                  <th className="r">Ação</th>
                </tr>
              </thead>
              <tbody>
                {visibleWalletStores.map((store) => {
                  const balance = balanceOf.get(store.id);
                  const low = balance != null && balance < lowLimit(store.id);
                  const consults = consultsOf(store.id);
                  const cost = perStore.get(store.id)?.cost ?? 0;
                  return (
                    <tr key={store.id}>
                      <td className="check-cell">
                        <input type="checkbox" aria-label={`Selecionar ${store.name}`} />
                      </td>
                      <td>
                        <div className="cell-main">
                          <Link href={`/operador/lojas/${store.id}`}>{store.name}</Link>
                        </div>
                        <div className="cell-sub">—</div>
                      </td>
                      <td className="r">{sampleError ? "—" : consults}</td>
                      <td className="r">{sampleError ? "—" : formatCents(cost)}</td>
                      <td className="r">
                        <span className="strong" style={low ? { color: "var(--red)" } : undefined}>
                          {balanceError || balance == null ? "—" : formatCents(balance)}
                        </span>
                        {low && (
                          <div className="cell-sub" style={{ color: "var(--red)" }}>
                            saldo baixo
                          </div>
                        )}
                      </td>
                      <td>
                        <div className="row-actions">
                          {isAdmin && (
                            <details className="a2-inline-action">
                              <summary className="btn btn-sm btn-primary">Ajustar saldo</summary>
                              <form action={adjustStoreCredit}>
                                <input type="hidden" name="store_id" value={store.id} />
                                <label className="a2-field">
                                  Valor (R$; negativo para tirar)
                                  <input name="amount" required placeholder="50,00 ou -50,00" />
                                </label>
                                <label className="a2-field">
                                  Motivo
                                  <input name="reason" required minLength={3} maxLength={300} />
                                </label>
                                <AdminSubmit className="a2-button">Registrar ajuste</AdminSubmit>
                              </form>
                            </details>
                          )}
                          <details className="op-menu">
                            <summary className="btn btn-sm">
                              Mais <OpIcon name="chevD" size={13} />
                            </summary>
                            <div className="menu">
                              <Link href={`/operador/lojas/${store.id}`}>Abrir ficha da loja</Link>
                              <Link href={`/operador/consultas?mes=${month}&loja=${store.id}#cs-historico`}>Ver extrato</Link>
                              {isAdmin && (
                                <form action={adjustStoreCredit}>
                                  <input type="hidden" name="store_id" value={store.id} />
                                  <label className="a2-field">
                                    Valor (R$)
                                    <input name="amount" required placeholder="50,00 ou -50,00" />
                                  </label>
                                  <label className="a2-field">
                                    Motivo
                                    <input name="reason" required minLength={3} maxLength={300} />
                                  </label>
                                  <button type="submit">Registrar ajuste</button>
                                </form>
                              )}
                            </div>
                          </details>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <div className="table-foot">Saldo zerado bloqueia novas consultas da loja até a recarga.</div>
        {storeTotal > STORE_PAGE_SIZE && (
          <AdminPagination
            page={currentStorePage}
            count={storeTotal}
            pageSize={STORE_PAGE_SIZE}
            href={storePageHref}
            label="Páginas das lojas"
          />
        )}
      </div>

      {canConsult && catalog && (
        <details id="nova-consulta" className="card card-pad" open={Boolean(initialDocument || params.erro)}>
          <summary className="section-title">Nova consulta</summary>
          <div className="card-body">
            {checkable &&
              (reuseUnavailable ? (
                <AdminAlert tone="warning">Não foi possível conferir consultas reaproveitáveis para este documento.</AdminAlert>
              ) : reusable ? (
                <AdminAlert tone="success">
                  Este documento tem consulta {reusableDays === 0 ? "de hoje" : `de ${reusableDays} dia(s) atrás`}.{" "}
                  <Link href={`/operador/consultas/${reusable.id}`}>Reaproveitar sem custo</Link>
                </AdminAlert>
              ) : (
                <p className="a2-helptext">Nenhuma consulta concluída deste documento nos últimos 30 dias.</p>
              ))}
            {params.erro && CONSULT_ERRORS[params.erro] && <AdminAlert tone="danger">{CONSULT_ERRORS[params.erro]}</AdminAlert>}
            {!catalog.configured ? (
              <AdminEmpty
                title="Chave do birô não configurada"
                description="A consulta só ficará disponível depois que o administrador configurar o provedor."
              />
            ) : catalog.items.length === 0 ? (
              <AdminEmpty title="Nenhum item disponível" description="O catálogo do provedor não tem itens para este ambiente." />
            ) : (
              <BureauConsultForm
                operator
                items={catalog.items.map((item) => ({ ...item, store_cents: item.price_cents }))}
                balanceCents={0}
                requestNonce={randomUUID()}
                initialDocument={initialDocument}
                bundles={catalog.bundles}
                preview={catalog.preview}
              />
            )}
          </div>
        </details>
      )}

      <details id="cs-historico" className="card card-pad">
        <summary className="section-title">Histórico de consultas</summary>
        <div className="card-body">
          <div className="toolbar">
            <form method="get" action="/operador/consultas" className="a2-consult-filters">
              <label className="a2-field">
                Mês
                <input name="mes" type="month" defaultValue={month} />
              </label>
              <label className="a2-field">
                Loja
                <select name="loja" defaultValue={storeFilter}>
                  <option value="">Todas as lojas</option>
                  {(stores ?? []).map((store) => (
                    <option key={store.id} value={store.id}>
                      {store.name}
                    </option>
                  ))}
                </select>
              </label>
              {origin && <input type="hidden" name="origem" value={origin} />}
              <button className="a2-button is-secondary" type="submit">
                Aplicar filtros
              </button>
            </form>
            <span style={{ flex: 1 }} />
            {!sampleError && <AdminCsvButton filename={`consultas-${month}.csv`} label="Exportar CSV" rows={csvRows} />}
          </div>
          <nav className="a2-consult-tabs" aria-label="Filtrar por origem">
            {[
              ["", "Todas as origens"],
              ["store", "Lojas"],
              ["operator", "CredCompras"],
            ].map(([value, label]) => (
              <Link key={value} href={monthQuery(value ? { origem: value } : {})} aria-current={origin === value ? "page" : undefined}>
                {label}
              </Link>
            ))}
          </nav>
          {sampleError && <AdminAlert tone="warning">Não foi possível carregar as consultas para exportação.</AdminAlert>}
          {emptyPage ? (
            <AdminEmpty
              title="Nenhuma consulta nesta página"
              action={
                <Link className="a2-button is-secondary" href={historyHref(1)}>
                  Ir para a primeira página
                </Link>
              }
            />
          ) : historyError ? (
            <AdminAlert tone="danger">Não foi possível carregar as consultas do mês.</AdminAlert>
          ) : !history?.length ? (
            <AdminEmpty title="Nenhuma consulta neste mês" description="Ajuste o mês, a loja ou a origem para buscar outro recorte." />
          ) : (
            <AdminTable label="Consultas do mês">
              <thead>
                <tr>
                  <th>Data</th>
                  <th>Origem</th>
                  <th>Documento</th>
                  <th>Itens</th>
                  <th>Custo</th>
                  <th>Cobrado</th>
                  <th>Situação</th>
                </tr>
              </thead>
              <tbody>
                {history.map((row) => {
                  const [label] = BUREAU_STATUS[row.status] ?? [row.status, "status-review"];
                  return (
                    <tr key={row.id}>
                      <td>{formatDateTime(row.created_at)}</td>
                      <td>
                        {row.source === "store" ? (
                          row.store_id ? (
                            <Link href={`/operador/lojas/${row.store_id}`}>
                              {one(row.stores as { name: string } | { name: string }[] | null)?.name ?? "Loja"}
                            </Link>
                          ) : (
                            (one(row.stores as { name: string } | { name: string }[] | null)?.name ?? "Loja")
                          )
                        ) : row.application_id ? (
                          <Link href={`/operador/solicitacoes/${row.application_id}#bureau`}>Análise</Link>
                        ) : (
                          <Link href={`/operador/consultas/${row.id}`}>Avulsa</Link>
                        )}
                      </td>
                      <td>
                        {row.document_type.toUpperCase()} {maskDocument(row.document)}
                      </td>
                      <td>{row.items.join(", ")}</td>
                      <td>
                        {row.provider_cost_cents == null || !Number.isFinite(Number(row.provider_cost_cents))
                          ? "—"
                          : formatCents(Number(row.provider_cost_cents))}
                      </td>
                      <td>{row.source === "store" ? formatCents(Number(row.charged_cents) - Number(row.refunded_cents)) : "—"}</td>
                      <td>
                        <AdminBadge tone={badgeTone(row.status)}>{label}</AdminBadge>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </AdminTable>
          )}
          {!emptyPage && !historyError && historyCount != null && (
            <AdminPagination
              page={page}
              count={historyCount}
              pageSize={pageSize}
              href={historyHref}
              label="Páginas do histórico de consultas"
            />
          )}
          <span className="screen-reader-only">
            {historyCount ?? 0} consulta(s). CSV e indicadores com as 1.000 consultas mais recentes do filtro.
          </span>
        </div>
      </details>

      <details id="cs-custos" className="card card-pad">
        <summary className="section-title">Custos e vendas</summary>
        <div className="a2-consult-insight-grid">
          <AdminPanel title="Custo no mês" description={`${month} · todas as lojas e consultas de análise`}>
            {totalsError || !totals ? (
              <AdminAlert tone="warning">Não foi possível carregar os totais do mês.</AdminAlert>
            ) : (
              <div className="a2-cost-summary">
                <strong>{formatCents(storeCost + operatorCost)}</strong>
                <dl>
                  <div>
                    <dt>Lojas (custo)</dt>
                    <dd>{formatCents(storeCost)}</dd>
                  </div>
                  <div>
                    <dt>Cobrado das lojas</dt>
                    <dd>{formatCents(charged)}</dd>
                  </div>
                  <div>
                    <dt>Receita (margem)</dt>
                    <dd>{formatCents(charged - storeCost)}</dd>
                  </div>
                  <div>
                    <dt>Análise (CredCompras)</dt>
                    <dd>{formatCents(operatorCost)}</dd>
                  </div>
                </dl>
              </div>
            )}
            {sampleError ? (
              <AdminAlert tone="warning">Não foi possível carregar a distribuição diária.</AdminAlert>
            ) : (
              <svg
                className="a2-consult-chart"
                viewBox="0 0 600 160"
                preserveAspectRatio="none"
                role="img"
                aria-label={`Consultas por dia em ${month}`}
              >
                <polyline points="0,150 600,150" stroke="var(--admin-line)" strokeWidth="2" fill="none" vectorEffect="non-scaling-stroke" />
                <polyline
                  points={points}
                  stroke="var(--admin-accent)"
                  strokeWidth="3"
                  fill="none"
                  vectorEffect="non-scaling-stroke"
                  strokeLinejoin="round"
                />
              </svg>
            )}
          </AdminPanel>
          <AdminPanel title="Custo × vendas por loja">
            {sampleError || salesError ? (
              <AdminAlert tone="warning">Não foi possível calcular o custo por venda.</AdminAlert>
            ) : !completeCost ? (
              <p className="a2-helptext">Custo por venda indisponível com os dados deste recorte.</p>
            ) : costRows.length === 0 ? (
              <AdminEmpty title="Nenhuma loja consultou neste recorte" />
            ) : (
              <AdminTable label="Custo de consulta por loja">
                <thead>
                  <tr>
                    <th>Loja</th>
                    <th>Consultas</th>
                    <th>Custo</th>
                    <th>Vendas</th>
                    <th>Custo/venda</th>
                  </tr>
                </thead>
                <tbody>
                  {costRows.map(([id, row]) => (
                    <tr key={id}>
                      <td>
                        <Link href={`/operador/lojas/${id}`}>{row.name}</Link>
                      </td>
                      <td>{row.consults}</td>
                      <td>{formatCents(row.cost)}</td>
                      <td>{row.sales}</td>
                      <td>{row.sales ? formatCents(Math.round(row.cost / row.sales)) : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </AdminTable>
            )}
          </AdminPanel>
        </div>
      </details>
    </AdminScreen>
  );
}
