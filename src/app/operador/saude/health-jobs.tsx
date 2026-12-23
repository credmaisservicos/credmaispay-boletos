import { AdminAlert, AdminBadge, AdminPanel } from "@/components/operator/admin-ui";
import { aiBatchSummary, heartbeatDuration, scheduledHeartbeat } from "@/lib/health";
import { formatDateTime } from "@/lib/ui/labels";
import { type HealthView, JOB_QUEUE_CHECKS, AI_QUEUE_CHECKS } from "./health-view";

export function HealthJobs({ view }: { view: HealthView }) {
  const { beatsError, checksError, byJob, paused, requiredJobs, problems, queues, jobs } = view;
  return (
    <>
      <AdminPanel title="Rotinas automáticas" description="Cada estado considera o último sucesso e o intervalo esperado.">
        {beatsError ? (
          <AdminAlert tone="danger">Não foi possível consultar as execuções.</AdminAlert>
        ) : (
          <div className="grid-2">
            {jobs.map(([job, limit]) => {
              const beat = byJob.get(job);
              const problem = problems.get(job);
              const waiting = !scheduledHeartbeat(job, requiredJobs) || (!beat && limit.optional && !requiredJobs.has(job));
              const firstPixRun = job === "pix_automatico" && !beat && !waiting;
              const pausedJob = paused && job !== "backup";
              const queueCheck = JOB_QUEUE_CHECKS[job];
              const queueFields =
                job === "analise_ia"
                  ? AI_QUEUE_CHECKS
                  : queueCheck
                    ? [[queueCheck, job === "boletos" ? "Aguardando emissão" : job === "resumos" ? "Resumos elegíveis" : "Itens na fila"]]
                    : [];
              const duration = heartbeatDuration(beat?.details);
              const pixEligible = beat?.details?.issuance_eligible;
              const extra =
                beat?.details && typeof beat.details === "object"
                  ? Object.entries(beat.details)
                      .filter(([key, value]) => key !== "duration_ms" && key !== "issuance_eligible" && value !== null && value !== "")
                      .map(([key, value]) => `${key}: ${String(value)}`)
                      .join(" · ")
                  : "";
              return (
                <article className="a2-health-job" key={job}>
                  <header>
                    <strong>{limit.label}</strong>
                    <AdminBadge tone={pausedJob || waiting || firstPixRun ? "warning" : problem ? "danger" : "success"}>
                      {pausedJob
                        ? "Pausada"
                        : waiting
                          ? "Aguardando configuração"
                          : firstPixRun
                            ? "Aguardando primeira execução"
                            : (problem ?? "Em dia")}
                    </AdminBadge>
                  </header>
                  <dl>
                    <div>
                      <dt>Última execução</dt>
                      <dd>{beat ? formatDateTime(beat.last_run_at) : "—"}</dd>
                    </div>
                    <div>
                      <dt>Último sucesso</dt>
                      <dd>{beat?.last_ok_at ? formatDateTime(beat.last_ok_at) : "—"}</dd>
                    </div>
                    {duration && (
                      <div>
                        <dt>Duração</dt>
                        <dd>{duration}</dd>
                      </div>
                    )}
                    {job === "pix_automatico" && beat && (
                      <div>
                        <dt>Elegíveis na última execução</dt>
                        <dd>
                          {typeof pixEligible === "number" && Number.isSafeInteger(pixEligible) && pixEligible >= 0
                            ? pixEligible
                            : "Indisponível"}
                        </dd>
                      </div>
                    )}
                    {queueFields.map(([key, label]) => {
                      const count = checksError ? undefined : queues.find((row) => row.check_key === key)?.count;
                      return (
                        <div key={key}>
                          <dt>{label}</dt>
                          <dd>{count ?? "Indisponível"}</dd>
                        </div>
                      );
                    })}
                  </dl>
                  <small>
                    Esperado a cada {limit.maxAgeMinutes >= 60 ? `${Math.round(limit.maxAgeMinutes / 60)} h` : `${limit.maxAgeMinutes} min`}
                  </small>
                  {job === "analise_ia" && beat?.details && aiBatchSummary(beat.details).map((line) => <small key={line}>{line}</small>)}
                  {extra && (
                    <details>
                      <summary>Detalhes técnicos</summary>
                      <p>{extra.slice(0, 300)}</p>
                    </details>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </AdminPanel>
    </>
  );
}
