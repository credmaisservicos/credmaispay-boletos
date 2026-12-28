import Link from "next/link";
import { AdminBar, AdminHeading, AdminMetric, AdminMetrics, AdminPagination, AdminPanel, AdminTable } from "@/components/operator/admin-ui";
import { Icon } from "@/components/op/icon";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import {
  RECEIVABLE_VIEWS as VIEWS,
  invalidReceivableFilter,
  receivablePeriod,
  receivableTotals,
  receivableView,
  type ReceivableSummaryRow,
} from "@/lib/operator/receivables";
import { loadSaleContextResult } from "@/lib/queries/billing";
import { loadOperatorStoreOptions } from "@/lib/queries/operator-stores";
import { parseUnitId } from "@/lib/store/active-unit.mjs";
import { PAID_METHOD_LABELS } from "@/lib/store/daily-cash";
import { formatCents, formatDay, todayInBrazil } from "@/lib/ui/labels";

type Installment = {
  id: string;
  store_id: string;
  sale_id: string;
  installment_number: number;
  due_on: string;
  amount_cents: number;
  kind: "installment" | "agreement" | "agreement_entry";
  period_day: string;
  status: string;
  paid_method: string | null;
};
type InstallmentPage = { rows?: Installment[]; summary?: ReceivableSummaryRow[]; total?: number; page?: number } | null;
type OperatorClient = Awaited<ReturnType<typeof requireOperator>>["client"];

async function loadNextReceivablesPage(
  client: OperatorClient,
  input: { today: string; store: string; filter: string; query: string; page: number; from: string; to: string },
) {
  return client.rpc("operator_billing_installment_page", {
    p_today: input.today,
    p_store_id: input.store || null,
    p_day: null,
    p_filter: input.filter,
    p_query: input.query,
    p_page: input.page,
    p_from: input.from || null,
    p_to: input.to || null,
  });
}

async function loadReceivablesPage(
  client: OperatorClient,
  backendURL: string | undefined,
  input: { today: string; store: string; filter: string; query: string; page: number; from: string; to: string },
) {
  if (backendURL) {
    const result = await loadGoReceivablesPage(client, backendURL, input);
    if (!result.error) return result;
  }
  return loadNextReceivablesPage(client, input);
}

async function loadGoReceivablesPage(
  client: OperatorClient,
  backendURL: string,
  input: { today: string; store: string; filter: string; query: string; page: number; from: string; to: string },
): Promise<{ data: InstallmentPage; error: unknown }> {
  try {
    const base = new URL(backendURL);
    if (!["http:", "https:"].includes(base.protocol) || base.username || base.password || base.search || base.hash) return { data: null, error: new Error("Invalid Go backend URL") };
    const { data: { session } } = await client.auth.getSession();
    if (!session?.access_token) return { data: null, error: new Error("Operator session unavailable") };
    const target = new URL("/api/operador/financeiro/recebimentos", base);
    for (const [key, value] of Object.entries({ today: input.today, store: input.store, filter: input.filter, q: input.query, page: String(input.page), from: input.from, to: input.to })) {
      if (value) target.searchParams.set(key, value);
    }
    const result = await fetch(target, { headers: { authorization: `Bearer ${session.access_token}` }, cache: "no-store", redirect: "manual", signal: AbortSignal.timeout(5_000) });
    if (!result.ok) {
      await result.body?.cancel();
      return { data: null, error: new Error("Go backend request failed") };
    }
    const value = await result.json() as InstallmentPage;
    if (!value || !Array.isArray(value.rows) || !Array.isArray(value.summary) || !Number.isSafeInteger(value.total) || !Number.isSafeInteger(value.page)) {
      return { data: null, error: new Error("Invalid Go receivables response") };
    }
    return { data: value, error: null };
  } catch {
    return { data: null, error: new Error("Go backend unavailable") };
  }
}

export default async function OperatorReceivablesPage({
  searchParams,
}: {
  searchParams: Promise<{ ver?: string; loja?: string; de?: string; ate?: string; q?: string; pagina?: string; abrir?: string }>;
}) {
  const { client, membership } = await requireOperator();
  const params = await searchParams;
  const canExport = operatorCan(membership.operator_role, "finance");
  const today = todayInBrazil();
  const view = receivableView(params.ver);
  const store = parseUnitId(params.loja) ?? "";
  if (invalidReceivableFilter(params, store)) {
    return (
      <div className="card card-pad" role="alert">
        Filtros inválidos. <Link href="/operador/financeiro/recebimentos">Limpar filtros</Link>
      </div>
    );
  }
  const period = receivablePeriod(params.de, params.ate);
  const search = typeof params.q === "string" ? params.q.trim().slice(0, 100) : "";
  const pageNo = Math.max(1, Number(params.pagina) || 1);
  const backendURL = process.env.GO_BACKEND_INTERNAL_URL?.trim();
  const [{ data: rawPage, error: listError }, { data: stores, error: storeError }] = await Promise.all([
    loadReceivablesPage(client, backendURL, { today, store, filter: `recebimentos:${view.key}`, query: search, page: pageNo, from: period.from, to: period.to }),
    loadOperatorStoreOptions(client),
  ]);
  const page = rawPage as InstallmentPage;
  const rows = page?.rows ?? [];
  const total = Number(page?.total ?? 0);
  const actualPage = Number(page?.page ?? pageNo);
  const summary = page?.summary ? receivableTotals(page.summary) : null;
  const totals = summary?.network;
  const rankedStores = [...(summary?.byStore ?? [])].sort((a, b) => b[1].pagos.cents - a[1].pagos.cents).slice(0, 5);
  const { contexts: sales, error: saleError } = await loadSaleContextResult(
    client,
    rows.map((row) => row.sale_id),
  );
  const names = new Map((stores ?? []).map((row) => [row.id, row.name as string]));
  const query = (key: string, nextPage?: number) =>
    new URLSearchParams({
      ...(key === VIEWS[0].key ? {} : { ver: key }),
      ...(store ? { loja: store } : {}),
      ...(period.from ? { de: period.from } : {}),
      ...(period.to ? { ate: period.to } : {}),
      ...(search ? { q: search } : {}),
      ...(nextPage && nextPage > 1 ? { pagina: String(nextPage) } : {}),
    });
  const href = (key: string) => `/operador/financeiro/recebimentos?${query(key)}`;
  const pageHref = (next: number) => `/operador/financeiro/recebimentos?${query(view.key, next)}`;
  const exportHref = `/operador/financeiro/recebimentos/exportar?${query(view.key)}`;
  const selected = params.abrir ? rows.find((row) => row.id === params.abrir) : undefined;
  const value = (key: keyof NonNullable<typeof totals>) => (totals ? formatCents(totals[key].cents) : "Indisponível");
  return (
    <>
      <AdminHeading
        title="Recebimentos"
        description="Parcelas comuns e de acordos. As pagas usam a data e o valor recebidos. As demais usam o vencimento em dia útil. Entradas de vendas ficam fora deste relatório."
        actions={
          canExport &&
          !listError &&
          summary &&
          !saleError &&
          !storeError && (
            <details className="op-menu">
              <summary className="btn">
                <Icon name="download" size={15} /> Exportar <Icon name="chevD" size={13} />
              </summary>
              <div className="menu">
                <a href={exportHref}>Exportar CSV</a>
              </div>
            </details>
          )
        }
      />
      <AdminMetrics>
        <AdminMetric
          label="A receber (próximas parcelas)"
          value={value("proximos")}
          hint={totals ? `${totals.proximos.count} parcelas a vencer` : "Resumo indisponível"}
        />
        <AdminMetric
          label="Em atraso"
          value={value("atrasados")}
          hint={totals ? `${totals.atrasados.count} parcelas vencidas` : "Resumo indisponível"}
        />
        <AdminMetric
          label="Recebido no período"
          value={value("pagos")}
          hint={totals ? `${totals.pagos.count} parcelas pagas` : "Resumo indisponível"}
        />
        <AdminMetric
          label="Total no filtro"
          value={totals ? formatCents(Object.values(totals).reduce((sum, item) => sum + item.cents, 0)) : "Indisponível"}
          hint="valores carregados"
        />
      </AdminMetrics>
      <div className="grid-main-side">
        <div>
          <AdminPanel className="is-flush">
            <AdminBar>
              <nav className="tabs" aria-label="Situação das parcelas">
                {VIEWS.map((item) => (
                  <Link className={`tab${item.key === view.key ? " active" : ""}`} key={item.key} href={href(item.key)}>
                    {item.label} <span className="t-count">{totals ? totals[item.key].count : "—"}</span>
                  </Link>
                ))}
              </nav>
              <span style={{ flex: 1 }} />
              <form action="/operador/financeiro/recebimentos" method="get" className="search-box">
                <input type="hidden" name="loja" value={store} />
                <input type="hidden" name="de" value={period.from} />
                <input type="hidden" name="ate" value={period.to} />
                <input className="input" name="q" aria-label="Filtrar nesta lista" defaultValue={search} placeholder="Cliente ou loja" />
                <input type="hidden" name="ver" value={view.key} />
                <button className="btn btn-sm" type="submit">
                  Buscar
                </button>
              </form>
            </AdminBar>
            <AdminBar>
              <form action="/operador/financeiro/recebimentos" method="get" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <input type="hidden" name="ver" value={view.key} />
                <input type="hidden" name="q" value={search} />
                <select className="select" name="loja" defaultValue={store} aria-label="Filtrar por loja">
                  <option value="">Todas as lojas</option>
                  {(stores ?? []).map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.name}
                    </option>
                  ))}
                </select>
                <input className="input" type="date" name="de" defaultValue={period.from} aria-label="Data inicial" />
                <input className="input" type="date" name="ate" defaultValue={period.to} aria-label="Data final" />
                <button className="btn btn-sm" type="submit">
                  Filtrar
                </button>
              </form>
            </AdminBar>
            {(!summary || Boolean(listError)) && (
              <div className="card-pad">
                <p className="muted">Não foi possível carregar as parcelas. Atualize para tentar novamente.</p>
              </div>
            )}
            {(saleError || storeError) && <p role="alert">Dados da venda ou da loja indisponíveis. Tente novamente.</p>}
            {!summary || Boolean(listError) ? null : rows.length ? (
              <>
                <AdminTable label="Parcelas recebidas" scroll>
                  <thead>
                    <tr>
                      <th>Cliente</th>
                      <th>Parcela</th>
                      <th>Forma</th>
                      <th>{view.key === "pagos" ? "Pagamento" : "Vencimento útil"}</th>
                      <th className="r">Valor</th>
                      <th className="r">Ação</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => {
                      const sale = sales.get(row.sale_id);
                      const late = row.kind === "installment" && view.key === "atrasados";
                      const method =
                        row.status === "paid"
                          ? (PAID_METHOD_LABELS[(row.paid_method ?? "other") as keyof typeof PAID_METHOD_LABELS] ?? "Boleto ou Pix")
                          : "Aguardando pagamento";
                      return (
                        <tr key={row.id}>
                          <td>
                            <div className="cell-main">{sale?.customerName ?? "Cliente"}</div>
                            <div className="cell-sub">{names.get(row.store_id) ?? "Loja"}</div>
                          </td>
                          <td>
                            {row.kind === "agreement_entry"
                              ? "Entrada do acordo"
                              : row.kind === "agreement"
                                ? `Acordo · ${row.installment_number}`
                                : `Parcela ${row.installment_number}`}
                          </td>
                          <td>{method}</td>
                          <td>{formatDay(row.period_day)}</td>
                          <td className="r strong">{formatCents(row.amount_cents)}</td>
                          <td>
                            <div className="row-actions">
                              <Link
                                className="btn btn-sm"
                                href={`/operador/financeiro/recebimentos?${query(view.key, actualPage)}&abrir=${encodeURIComponent(row.id)}`}
                              >
                                Ver
                              </Link>
                              <details className="op-menu">
                                <summary className="btn btn-sm">Mais</summary>
                                <div className="menu">
                                  <Link href={`/operador/solicitacoes/${sale?.applicationId ?? ""}`}>Abrir venda</Link>
                                  {late && <Link href="/operador/cobranca-hoje">Cobrar</Link>}
                                </div>
                              </details>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </AdminTable>
                <AdminPagination page={actualPage} count={total} pageSize={50} href={pageHref} label="Páginas de recebimentos" />
                <div className="table-foot">Mostrando {rows.length} parcelas com os filtros atuais.</div>
              </>
            ) : (
              <div className="empty">
                <h3>{view.empty}</h3>
                <p>Troque a aba, a loja, o período ou limpe a busca para ver outras parcelas.</p>
              </div>
            )}
          </AdminPanel>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <AdminPanel className="is-pad">
            <h2 className="section-title">Resumo por loja</h2>
            <div className="section-sub">Recebido no período</div>
            {rankedStores.length ? (
              <div className="link-list" style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 10 }}>
                {rankedStores.map(([unitId, unitTotals]) => (
                  <Link
                    key={unitId}
                    href={`/operador/financeiro/recebimentos?${new URLSearchParams({ ...Object.fromEntries(query("pagos")), loja: unitId })}`}
                  >
                    {names.get(unitId) ?? "Loja"} · {formatCents(unitTotals.pagos.cents)}
                  </Link>
                ))}
              </div>
            ) : (
              <p className="muted">Resumo indisponível.</p>
            )}
          </AdminPanel>
        </div>
      </div>
      {selected && (
        <>
          <Link className="overlay open" href={pageHref(actualPage)} aria-label="Fechar detalhes" />
          <aside className="drawer open" role="dialog" aria-modal="true">
            <div className="drawer-head">
              <div>
                <h2>{sales.get(selected.sale_id)?.customerName ?? "Cliente"}</h2>
                <p>
                  {selected.kind === "installment" ? "Parcela" : "Acordo"} {selected.installment_number} · Vencimento original{" "}
                  {formatDay(selected.due_on)}
                </p>
              </div>
              <Link href={pageHref(actualPage)} aria-label="Fechar">
                ×
              </Link>
            </div>
            <div className="drawer-body">
              <div className="d-section">
                <h3>Recebimento</h3>
                <dl className="kv">
                  <div>
                    <dt>Loja</dt>
                    <dd>{names.get(selected.store_id) ?? "Loja"}</dd>
                  </div>
                  <div>
                    <dt>Valor</dt>
                    <dd>
                      <b>{formatCents(selected.amount_cents)}</b>
                    </dd>
                  </div>
                  <div>
                    <dt>Situação</dt>
                    <dd>{selected.status === "paid" ? "Paga" : view.key === "atrasados" ? "Em atraso" : "A vencer"}</dd>
                  </div>
                </dl>
              </div>
            </div>
          </aside>
        </>
      )}
    </>
  );
}
