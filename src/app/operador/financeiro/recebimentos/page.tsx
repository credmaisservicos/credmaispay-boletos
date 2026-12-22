import Link from "next/link";
import { AdminPagination } from "@/components/operator/admin-ui";
import { Icon } from "@/components/op/icon";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import {
  RECEIVABLE_VIEWS as VIEWS,
  receivablePeriod,
  receivableTotals,
  receivableView,
  type ReceivableSummaryRow,
} from "@/lib/operator/receivables";
import { loadSaleContexts } from "@/lib/queries/billing";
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
  status: string;
  paid_method: string | null;
};
type InstallmentPage = { rows?: Installment[]; total?: number; page?: number } | null;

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
  const period = receivablePeriod(params.de, params.ate);
  const search = typeof params.q === "string" ? params.q.trim().slice(0, 100) : "";
  const pageNo = Math.max(1, Number(params.pagina) || 1);
  const [{ data: summaryRows, error: summaryError }, { data: rawPage, error: listError }, { data: stores }] = await Promise.all([
    client.rpc("operator_receivables_summary", { p_store_id: store || null, p_from: period.from || null, p_to: period.to || null }),
    client.rpc("operator_billing_installment_page", {
      p_today: today,
      p_store_id: store || null,
      p_day: null,
      p_filter: view.filter,
      p_query: search,
      p_page: pageNo,
      p_from: period.from || null,
      p_to: period.to || null,
    }),
    loadOperatorStoreOptions(client),
  ]);
  const page = rawPage as InstallmentPage;
  const rows = page?.rows ?? [];
  const total = Number(page?.total ?? 0);
  const actualPage = Number(page?.page ?? pageNo);
  const totals = summaryError ? null : receivableTotals((summaryRows ?? []) as ReceivableSummaryRow[]).network;
  const sales = await loadSaleContexts(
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
      <div className="screen-head">
        <div className="titles">
          <h1>Recebimentos</h1>
          <p className="lede">Parcelas que vão entrar, as atrasadas e as já pagas. Exporte para conferir com o extrato quando precisar.</p>
        </div>
        <div className="head-actions">
          {canExport && (
            <details className="op-menu">
              <summary className="btn">
                <Icon name="download" size={15} /> Exportar <Icon name="chevD" size={13} />
              </summary>
              <div className="menu">
                <a href={exportHref}>Exportar CSV</a>
              </div>
            </details>
          )}
        </div>
      </div>
      <div className="metrics">
        <div className="metric">
          <div className="m-label">A receber (próximas parcelas)</div>
          <div className="m-value">{value("proximos")}</div>
          <div className="m-note">{totals ? `${totals.proximos.count} parcelas a vencer` : "Resumo indisponível"}</div>
        </div>
        <div className="metric">
          <div className="m-label">Em atraso</div>
          <div className="m-value">{value("atrasados")}</div>
          <div className="m-note">{totals ? `${totals.atrasados.count} parcelas vencidas` : "Resumo indisponível"}</div>
        </div>
        <div className="metric">
          <div className="m-label">Recebido no período</div>
          <div className="m-value">{value("pagos")}</div>
          <div className="m-note">{totals ? `${totals.pagos.count} parcelas pagas` : "Resumo indisponível"}</div>
        </div>
        <div className="metric">
          <div className="m-label">Total no filtro</div>
          <div className="m-value">
            {totals ? formatCents(Object.values(totals).reduce((sum, item) => sum + item.cents, 0)) : "Indisponível"}
          </div>
          <div className="m-note">valores carregados</div>
        </div>
      </div>
      <div className="grid-main-side">
        <div>
          <div className="card">
            <div className="toolbar">
              <nav className="tabs" aria-label="Situação das parcelas">
                {VIEWS.map((item) => (
                  <Link className={`tab${item.key === view.key ? " active" : ""}`} key={item.key} href={href(item.key)}>
                    {item.label} <span className="t-count">{totals ? totals[item.key].count : "—"}</span>
                  </Link>
                ))}
              </nav>
              <span style={{ flex: 1 }} />
              <form action="/operador/financeiro/recebimentos" method="get" className="search-box">
                <input className="input" name="q" defaultValue={search} placeholder="Cliente ou loja" />
                <input type="hidden" name="ver" value={view.key} />
                <button className="btn btn-sm" type="submit">
                  Buscar
                </button>
              </form>
            </div>
            <div className="toolbar">
              <form action="/operador/financeiro/recebimentos" method="get" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <input type="hidden" name="ver" value={view.key} />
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
            </div>
            {(summaryError || listError) && (
              <div className="card-pad">
                <p className="muted">Não foi possível carregar as parcelas. Atualize para tentar novamente.</p>
              </div>
            )}
            {rows.length ? (
              <div className="table-wrap">
                <table className="tbl">
                  <thead>
                    <tr>
                      <th>Cliente</th>
                      <th>Parcela</th>
                      <th>Forma</th>
                      <th>Vencimento</th>
                      <th className="r">Valor</th>
                      <th className="r">Ação</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => {
                      const sale = sales.get(row.sale_id);
                      const late = row.status !== "paid" && row.due_on < today;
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
                          <td>Parcela {row.installment_number}</td>
                          <td>{method}</td>
                          <td>{formatDay(row.due_on)}</td>
                          <td className="r strong">{formatCents(row.amount_cents)}</td>
                          <td>
                            <div className="row-actions">
                              <Link
                                className="btn btn-sm"
                                href={`/operador/financeiro/recebimentos?${query(view.key)}&abrir=${encodeURIComponent(row.id)}`}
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
                </table>
                <AdminPagination page={actualPage} count={total} pageSize={50} href={pageHref} label="Páginas de recebimentos" />
                <div className="table-foot">Mostrando {rows.length} parcelas com os filtros atuais.</div>
              </div>
            ) : (
              <div className="empty">
                <h3>{view.empty}</h3>
                <p>Troque a aba, a loja, o período ou limpe a busca para ver outras parcelas.</p>
              </div>
            )}
          </div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div className="card card-pad">
            <h2 className="section-title">Resumo por loja</h2>
            <div className="section-sub">Recebido no período</div>
            {stores?.length ? (
              <div className="link-list" style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 10 }}>
                {stores.slice(0, 5).map((storeOption) => (
                  <Link
                    key={storeOption.id}
                    href={`/operador/financeiro/recebimentos?${query(view.key)}&loja=${encodeURIComponent(storeOption.id)}`}
                  >
                    {storeOption.name}
                  </Link>
                ))}
              </div>
            ) : (
              <p className="muted">Resumo indisponível.</p>
            )}
          </div>
        </div>
      </div>
      {selected && (
        <>
          <Link className="overlay open" href={href(view.key)} aria-label="Fechar detalhes" />
          <aside className="drawer open" role="dialog" aria-modal="true">
            <div className="drawer-head">
              <div>
                <h2>{sales.get(selected.sale_id)?.customerName ?? "Cliente"}</h2>
                <p>
                  Parcela {selected.installment_number} · {formatDay(selected.due_on)}
                </p>
              </div>
              <Link href={href(view.key)} aria-label="Fechar">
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
                    <dd>{selected.status === "paid" ? "Paga" : selected.due_on < today ? "Em atraso" : "A vencer"}</dd>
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
