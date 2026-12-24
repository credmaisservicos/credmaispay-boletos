import Link from "next/link";
import { AdminCsvButton } from "@/components/operator/admin-csv-button";
import { AdminAlert, AdminBadge, AdminBar, AdminEmpty, AdminPagination, AdminTable } from "@/components/operator/admin-ui";
import { BUREAU_STATUS, maskDocument } from "@/lib/bureau/items";
import { formatCents, formatDateTime } from "@/lib/ui/labels";
import { type BureauView, one, badgeTone } from "./bureau-view";

export function BureauHistory({ view }: { view: BureauView }) {
  const {
    month,
    storeFilter,
    origin,
    page,
    pageSize,
    history,
    historyCount,
    historyError,
    sampleError,
    stores,
    emptyPage,
    monthQuery,
    historyHref,
    csvRows,
  } = view;
  return (
    <>
      <details id="cs-historico" className="a2-panel is-pad">
        <summary className="section-title">Histórico de consultas</summary>
        <div className="card-body">
          <AdminBar>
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
          </AdminBar>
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
    </>
  );
}
