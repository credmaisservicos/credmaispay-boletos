import "./operator-health.css";
import Link from "next/link";
import { RefreshCw } from "lucide-react";
import { AdminLiveRefresh } from "@/components/operator/admin-live-refresh";
import { AdminAlert, AdminHeading, AdminMetric, AdminMetrics, AdminScreen } from "@/components/operator/admin-ui";
import { formatDateTime } from "@/lib/ui/labels";
import { loadHealthView } from "./health-view";
import { HealthSummary } from "./health-summary";
import { HealthJobs } from "./health-jobs";
import { HealthIntegrations } from "./health-integrations";
import { HealthQueues } from "./health-queues";

export default async function OperatorHealthPage() {
  const view = await loadHealthView();
  const {
    now,
    beatsError,
    checksError,
    anomalies,
    anomaliesError,
    byJob,
    paused,
    offsiteMissing,
    dataErrors,
    alertQueues,
    attention,
    jobs,
    inOrder,
  } = view;
  return (
    <AdminScreen>
      <div className="rede-screen">
        <AdminLiveRefresh seconds={60} />
        <AdminHeading
          eyebrow="Sistema · Atualização automática a cada minuto"
          title="Monitoramento do sistema"
          description={`Verificado em ${formatDateTime(new Date(now).toISOString())}.`}
          actions={
            <>
              <Link className="btn" href="/operador/entregas" prefetch={false}>
                Entregas e recuperação
              </Link>
              <Link className="btn btn-primary" href="/operador/saude" prefetch={false}>
                <RefreshCw size={14} aria-hidden="true" />
                Atualizar
              </Link>
            </>
          }
        />
        <AdminMetrics>
          <AdminMetric
            label="Pontos de atenção"
            value={attention}
            hint={dataErrors ? `${dataErrors} consulta(s) indisponível(is)` : "Filas, rotinas, integrações e avisos"}
            tone={attention ? "attn" : undefined}
          />
          <AdminMetric
            label="Rotinas em dia"
            value={beatsError ? "—" : `${inOrder} de ${jobs.length}`}
            hint={paused ? "Rotinas pausadas para manutenção" : "Última execução comparada ao intervalo esperado"}
          />
          <AdminMetric label="Filas com alerta" value={checksError ? "—" : alertQueues} hint="Itens aguardando tratamento" />
          <AdminMetric
            label="Divergências Asaas"
            value={anomaliesError ? "—" : (anomalies?.length ?? 0)}
            hint="Eventos recentes sem liquidação automática"
          />
        </AdminMetrics>
        {dataErrors > 0 && (
          <AdminAlert tone="warning">
            Parte dos dados de monitoramento está indisponível. O estado das seções afetadas aparece abaixo.
          </AdminAlert>
        )}
        {offsiteMissing && (
          <AdminAlert tone="warning">
            O backup está no servidor; falta configurar uma cópia externa para proteger os dados em caso de perda do VPS.
          </AdminAlert>
        )}
        {byJob.get("alerta")?.last_error && (
          <AdminAlert tone="warning">O último aviso do sistema falhou. Haverá nova tentativa na próxima verificação.</AdminAlert>
        )}

        <HealthSummary view={view} />

        <HealthJobs view={view} />

        <HealthIntegrations view={view} />
        <HealthQueues view={view} />
      </div>
    </AdminScreen>
  );
}
