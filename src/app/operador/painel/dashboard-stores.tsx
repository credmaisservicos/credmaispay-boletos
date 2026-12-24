import Link from "next/link";
import { AdminAlert, AdminEmpty, AdminPanel, AdminPagination, AdminTable } from "@/components/operator/admin-ui";
import { formatCents } from "@/lib/ui/labels";
import { type DashboardView, percent, minutes, integer } from "./dashboard-view";

export function DashboardStores({ view }: { view: DashboardView }) {
  const { error, rows, search, order, direction, sortState, filtered, page, visible, periodQuery, pageHref, sortHref } = view;
  return (
    <>
      {!error && (
        <AdminPanel
          title="Resultados por loja"
          description={`${filtered.length} loja(s) · busca, ordenação e paginação aplicadas nesta lista.`}
        >
          <form className="a2-filter-form" method="get" action="/operador/painel#lojas">
            {Object.entries(periodQuery).map(([name, value]) => (
              <input key={name} type="hidden" name={name} value={value} />
            ))}
            {order && (
              <>
                <input type="hidden" name="ordem" value={order} />
                <input type="hidden" name="direcao" value={direction} />
              </>
            )}
            <label className="a2-field" htmlFor="dashboard-store">
              <span>Filtrar nesta lista</span>
              <input id="dashboard-store" name="q" type="search" defaultValue={search} maxLength={100} placeholder="Nome da loja" />
            </label>
            <button className="a2-button is-primary" type="submit">
              Buscar
            </button>
            {search && (
              <Link className="a2-button" href={`/operador/painel?${new URLSearchParams(periodQuery)}#lojas`}>
                Limpar
              </Link>
            )}
          </form>
          {rows.length >= 1000 && (
            <AdminAlert tone="warning">A consulta atingiu o limite de 1.000 lojas; confira o recorte nos relatórios.</AdminAlert>
          )}
          {visible.length === 0 ? (
            <AdminEmpty title={search ? "Nenhuma loja encontrada" : "Nenhuma loja cadastrada"} />
          ) : (
            <AdminTable label="Resultados financeiros por loja">
              <thead>
                <tr>
                  <th>Loja</th>
                  <th>Solicitações</th>
                  <th aria-sort={sortState("aprovacao")}>
                    <Link className="a2-text-link" href={sortHref("aprovacao")}>
                      Aprovação
                    </Link>
                  </th>
                  <th>Tempo médio</th>
                  <th>Vendas</th>
                  <th aria-sort={sortState("vendido")}>
                    <Link className="a2-text-link" href={sortHref("vendido")}>
                      Vendido
                    </Link>
                  </th>
                  <th aria-sort={sortState("recebido")}>
                    <Link className="a2-text-link" href={sortHref("recebido")}>
                      Recebido
                    </Link>
                  </th>
                  <th aria-sort={sortState("aberto")}>
                    <Link className="a2-text-link" href={sortHref("aberto")}>
                      Em aberto
                    </Link>
                  </th>
                  <th aria-sort={sortState("vencido")}>
                    <Link className="a2-text-link" href={sortHref("vencido")}>
                      Vencido
                    </Link>
                  </th>
                  <th>Repasses pendentes</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((row) => (
                  <tr key={row.store_id}>
                    <td>
                      <Link className="a2-text-link" href={`/operador/lojas/${row.store_id}`}>
                        {row.store_name}
                      </Link>
                      {!row.store_active && <small>Suspensa</small>}
                    </td>
                    <td>
                      {integer.format(row.applications)}
                      {row.cancelled > 0 && <small>{integer.format(row.cancelled)} cancelada(s)</small>}
                    </td>
                    <td>
                      {percent(row.approved, row.approved + row.rejected)}
                      <small>
                        {row.approved} de {row.approved + row.rejected}
                      </small>
                    </td>
                    <td>{minutes(row.avg_review_minutes)}</td>
                    <td>{integer.format(row.sales)}</td>
                    <td>{formatCents(row.sold_cents)}</td>
                    <td>
                      {formatCents(row.received_cents)}
                      <small>Saldo {formatCents(row.credmais_share_cents)}</small>
                    </td>
                    <td>{formatCents(row.open_cents)}</td>
                    <td>
                      {formatCents(row.overdue_cents)}
                      <small>{percent(row.overdue_cents, row.open_cents)}</small>
                    </td>
                    <td>{formatCents(row.payout_pending_cents)}</td>
                  </tr>
                ))}
              </tbody>
            </AdminTable>
          )}
          <AdminPagination page={page} count={filtered.length} pageSize={20} href={pageHref} label="Páginas de lojas" />
        </AdminPanel>
      )}
    </>
  );
}
