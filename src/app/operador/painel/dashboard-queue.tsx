import Link from "next/link";
import { AdminAlert, AdminEmpty, AdminMetric, AdminMetrics, AdminPanel, AdminTable } from "@/components/operator/admin-ui";
import { operatorCan } from "@/lib/operator/permissions";
import { addDays } from "@/lib/ui/dates";
import { formatCents, formatDateTime, formatDay, waitLabel } from "@/lib/ui/labels";
import { type DashboardView, PERIODS, percent, integer } from "./dashboard-view";

export function DashboardQueueAndResults({ view }: { view: DashboardView }) {
  const {
    today,
    customStart,
    customDays,
    period,
    since,
    error,
    total,
    delta,
    role,
    storeName,
    open,
    overdue,
    sales,
    periodReceived,
    search,
    order,
    direction,
    recentError,
    recentRows,
  } = view;
  return (
    <>
      <AdminPanel
        title="Próximas análises"
        description="Até seis solicitações, priorizando quem está esperando na loja e depois as mais antigas."
        actions={
          <Link className="a2-button" href="/operador/fila">
            Ver fila completa
          </Link>
        }
      >
        {recentError ? (
          <AdminAlert tone="danger">Não foi possível carregar as solicitações.</AdminAlert>
        ) : recentRows.length === 0 ? (
          <AdminEmpty title="Nenhuma solicitação aguardando análise" />
        ) : (
          <AdminTable label="Próximas solicitações para análise">
            <thead>
              <tr>
                <th>Protocolo</th>
                <th>Loja</th>
                <th>Valor</th>
                <th>Tempo de espera</th>
                <th>Ação</th>
              </tr>
            </thead>
            <tbody>
              {recentRows.map((row) => (
                <tr key={row.id}>
                  <td>
                    {row.protocol}
                    {row.customer_waiting && <small>Cliente esperando na loja</small>}
                  </td>
                  <td>{storeName.get(row.store_id) ?? "Loja"}</td>
                  <td>{formatCents(Number(row.proposed_sale_amount_cents))}</td>
                  <td>{row.submitted_at ? waitLabel(row.submitted_at) : "Aguardando análise"}</td>
                  <td>
                    <Link className="a2-text-link" href={`/operador/solicitacoes/${row.id}`}>
                      {operatorCan(role, "credit") ? "Analisar" : "Abrir"}
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </AdminTable>
        )}
      </AdminPanel>

      <AdminPanel
        title="Resultados"
        description={`Período: ${period.label}. Dados desde ${formatDay(since)}; consulta em ${formatDateTime(new Date().toISOString())}.`}
      >
        <form className="a2-filter-form" method="get">
          {search && <input type="hidden" name="q" value={search} />}
          {order && (
            <>
              <input type="hidden" name="ordem" value={order} />
              <input type="hidden" name="direcao" value={direction} />
            </>
          )}
          <label className="a2-field" htmlFor="dashboard-period">
            <span>Período</span>
            <select id="dashboard-period" name="periodo" defaultValue={customDays ? "custom" : period.key}>
              {PERIODS.map((item) => (
                <option value={item.key} key={item.key}>
                  {item.label}
                </option>
              ))}
              <option value="custom">Desde uma data</option>
            </select>
          </label>
          <label className="a2-field" htmlFor="dashboard-since">
            <span>Data inicial</span>
            <input
              id="dashboard-since"
              type="date"
              name="desde"
              min={addDays(today, -730)}
              max={addDays(today, -1)}
              defaultValue={customDays ? customStart : ""}
            />
          </label>
          <button className="a2-button is-primary" type="submit">
            Aplicar período
          </button>
        </form>
        {!error && (
          <AdminMetrics>
            <AdminMetric
              label="Vendas financiadas"
              value={formatCents(total("sold_cents"))}
              hint={`${integer.format(sales)} venda(s) · ${delta("sold_cents", true)}`}
            />
            <AdminMetric
              label="Recebido no período"
              value={periodReceived == null ? "Indisponível" : formatCents(periodReceived)}
              hint="Entradas e parcelas pagas no período"
            />
            <AdminMetric label="Carteira em aberto" value={formatCents(open)} hint="Saldo atual de parcelas não quitadas" />
            <AdminMetric
              label="Parcelas vencidas"
              value={formatCents(overdue)}
              hint={`${percent(overdue, open)} da carteira atual`}
              tone="attn"
            />
          </AdminMetrics>
        )}
      </AdminPanel>
    </>
  );
}
