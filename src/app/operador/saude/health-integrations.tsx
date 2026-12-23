import { AdminAlert, AdminEmpty, AdminPanel, AdminTable } from "@/components/operator/admin-ui";
import { formatDateTime } from "@/lib/ui/labels";
import { PROVIDERS } from "@/lib/provider-observability";
import { type HealthView, ProviderMetric, WEBHOOK_ANOMALIES } from "./health-view";

export function HealthIntegrations({ view }: { view: HealthView }) {
  const { anomalies, anomaliesError, providerMetrics, providerError } = view;
  return (
    <>
      <AdminPanel title="Integrações externas" description="Métricas da hora atual e das 23 horas anteriores: volume, falhas e latência.">
        {providerError ? (
          <AdminAlert tone="danger">Não foi possível consultar as integrações.</AdminAlert>
        ) : (
          <div className="a2-health-jobs">
            {Object.entries(PROVIDERS).map(([provider, label]) => {
              const history = ((providerMetrics ?? []) as ProviderMetric[]).filter((row) => row.provider === provider);
              const requests = history.reduce((sum, row) => sum + row.request_count, 0);
              const failuresCount = history.reduce((sum, row) => sum + row.failure_count, 0);
              const totalMs = history.reduce((sum, row) => sum + row.total_ms, 0);
              return (
                <article className="a2-health-job" key={provider}>
                  <strong>{label}</strong>
                  {requests === 0 ? (
                    <p className="a2-muted">Sem chamadas registradas nesse período.</p>
                  ) : (
                    <>
                      <dl>
                        <div>
                          <dt>Chamadas</dt>
                          <dd>{requests}</dd>
                        </div>
                        <div>
                          <dt>Falhas</dt>
                          <dd>{failuresCount}</dd>
                        </div>
                        <div>
                          <dt>Latência média</dt>
                          <dd>{Math.round(totalMs / requests)} ms</dd>
                        </div>
                      </dl>
                      <details>
                        <summary>Histórico por hora</summary>
                        <ul>
                          {history.map((row) => (
                            <li key={row.hour_start}>
                              {formatDateTime(row.hour_start)} · {row.request_count} chamadas · {row.failure_count} falhas ·{" "}
                              {row.request_count ? Math.round(row.total_ms / row.request_count) : 0} ms média · pico {row.max_ms} ms
                            </li>
                          ))}
                        </ul>
                      </details>
                    </>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </AdminPanel>

      <AdminPanel title="Divergências do Asaas" description="Eventos reconhecidos pelo webhook que não foram liquidados automaticamente.">
        {anomaliesError ? (
          <AdminAlert tone="danger">Não foi possível consultar as divergências.</AdminAlert>
        ) : !anomalies?.length ? (
          <AdminEmpty title="Nenhuma divergência recente" />
        ) : (
          <AdminTable label="Divergências do Asaas">
            <thead>
              <tr>
                <th>Motivo</th>
                <th>Referências</th>
                <th>Data</th>
                <th>Tratamento</th>
              </tr>
            </thead>
            <tbody>
              {anomalies.map((row) => (
                <tr key={row.id}>
                  <td>
                    <strong>{WEBHOOK_ANOMALIES[row.reason] ?? row.reason}</strong>
                  </td>
                  <td>
                    {row.recorded_remote_id} → {row.received_remote_id}
                    <small>
                      {row.recorded_event_type} → {row.received_event_type}
                    </small>
                  </td>
                  <td>{formatDateTime(row.created_at)}</td>
                  <td>
                    {row.reason === "pix_automatic_authorization_unmatched"
                      ? "Confira a autorização no Asaas antes de liberar outra forma de pagamento."
                      : "Confira a cobrança ou transferência e reconcilie antes de fazer baixa manual."}
                  </td>
                </tr>
              ))}
            </tbody>
          </AdminTable>
        )}
      </AdminPanel>
    </>
  );
}
