import { AdminAlert, AdminEmpty, AdminPanel, AdminTable } from "@/components/operator/admin-ui";
import { formatCents } from "@/lib/ui/labels";
import { type DashboardView, percent, minutes, integer } from "./dashboard-view";

export function DashboardIndicators({ view }: { view: DashboardView }) {
  const {
    error,
    reviewError,
    teamError,
    seriesError,
    reconciliationError,
    payments,
    total,
    delta,
    sales,
    approved,
    received,
    decided,
    exceptions,
    operatorRows,
    monthRows,
    avgReview,
  } = view;
  return (
    <>
      {!error && (
        <div className="grid-2">
          <AdminPanel title="Indicadores do período" description="Volume de propostas, decisões e valores de operação.">
            <dl className="a2-dashboard-facts">
              <div>
                <dt>Solicitações recebidas</dt>
                <dd>{integer.format(received)}</dd>
              </div>
              <div>
                <dt>Decididas</dt>
                <dd>
                  {integer.format(decided)} · {percent(decided, received)}
                </dd>
              </div>
              <div>
                <dt>Aprovadas</dt>
                <dd>
                  {integer.format(approved)} · {percent(approved, decided)}
                </dd>
              </div>
              <div>
                <dt>Vendas concluídas</dt>
                <dd>{integer.format(sales)}</dd>
              </div>
              <div>
                <dt>Taxa de aprovação</dt>
                <dd>{percent(approved, decided)}</dd>
              </div>
              <div>
                <dt>Tempo médio de análise</dt>
                <dd>{minutes(avgReview)}</dd>
              </div>
              <div>
                <dt>Antecipações a enviar</dt>
                <dd>{formatCents(total("payout_pending_cents"))}</dd>
              </div>
              <div>
                <dt>Antecipado no período</dt>
                <dd>
                  {formatCents(total("payout_completed_cents"))} · {delta("payout_completed_cents", true)}
                </dd>
              </div>
              <div>
                <dt>Recebido menos antecipações</dt>
                <dd>{formatCents(total("credmais_share_cents"))}</dd>
              </div>
              <div>
                <dt>Exceções de dinheiro</dt>
                <dd>{reconciliationError ? "Indisponível" : `${integer.format(exceptions.count)} · ${formatCents(exceptions.amount)}`}</dd>
              </div>
            </dl>
            {reconciliationError && <AdminAlert tone="warning">Resumo da conciliação indisponível.</AdminAlert>}
          </AdminPanel>
          <AdminPanel title="Análises por operador" description="Primeira decisão registrada por solicitação no período.">
            {reviewError ? (
              <AdminAlert tone="danger">Não foi possível carregar as decisões.</AdminAlert>
            ) : operatorRows.length === 0 ? (
              <AdminEmpty title="Nenhuma decisão neste período" />
            ) : (
              <AdminTable label="Desempenho dos operadores">
                <thead>
                  <tr>
                    <th>Operador</th>
                    <th>Decisões</th>
                    <th>Tempo médio</th>
                  </tr>
                </thead>
                <tbody>
                  {operatorRows.map((row) => (
                    <tr key={row.id}>
                      <td>{row.name}</td>
                      <td>{integer.format(row.count)}</td>
                      <td>{minutes(row.avg)}</td>
                    </tr>
                  ))}
                </tbody>
              </AdminTable>
            )}
            {teamError && <AdminAlert tone="warning">Os nomes da equipe estão indisponíveis.</AdminAlert>}
          </AdminPanel>
        </div>
      )}

      {!error && (
        <AdminPanel
          title="Movimento mensal"
          description="Vendas e recebimentos dos últimos 12 meses; a aprovação usa o mês de envio da solicitação."
        >
          {seriesError ? (
            <AdminAlert tone="danger">Série mensal indisponível.</AdminAlert>
          ) : (
            <AdminTable label="Vendas, recebimentos e aprovações mensais">
              <thead>
                <tr>
                  <th>Mês</th>
                  <th>Vendido</th>
                  <th>Recebido</th>
                  <th>Taxa de aprovação</th>
                </tr>
              </thead>
              <tbody>
                {monthRows.map((row) => (
                  <tr key={row.key}>
                    <td>{row.label}</td>
                    <td>{formatCents(row.sold)}</td>
                    <td>{payments.error || row.received === undefined ? "Indisponível" : formatCents(row.received)}</td>
                    <td>{percent(row.approved, row.approved + row.rejected)}</td>
                  </tr>
                ))}
              </tbody>
            </AdminTable>
          )}
        </AdminPanel>
      )}
    </>
  );
}
