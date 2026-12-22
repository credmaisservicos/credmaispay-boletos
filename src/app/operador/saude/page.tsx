import Link from "next/link";
import type { ReactNode } from "react";
import { RefreshCw } from "lucide-react";
import { AdminLiveRefresh } from "@/components/operator/admin-live-refresh";
import { AdminAlert, AdminBadge, AdminEmpty, AdminPanel, AdminScreen, AdminTable } from "@/components/operator/admin-ui";
import {
  aiBatchSummary,
  asaasConfigurationProblem,
  backupOffsiteWarning,
  cronPaused,
  HEALTH_CHECKS,
  HEARTBEAT_LIMITS,
  heartbeatDuration,
  heartbeatProblems,
  monthlyReportsScheduled,
  requiredHeartbeatJobs,
  scheduledHeartbeat,
  type Heartbeat,
} from "@/lib/health";
import { getBankConfig } from "@/lib/bank/asaas";
import { bureauConfigured } from "@/lib/bureau/ecredpro";
import { requireOperator } from "@/lib/operator/context";
import { formatDateTime } from "@/lib/ui/labels";
import { aiReviewConfigured } from "@/lib/ai/credit-review";
import { PROVIDERS } from "@/lib/provider-observability";
import "./operator-health.css";
import { ProtoCard, ProtoHead, ProtoMetric } from "@/components/op/proto-primitives";

const RedeHead = ({
  title,
  description,
  eyebrow,
  actions,
}: {
  title: string;
  description?: ReactNode;
  eyebrow?: ReactNode;
  actions?: ReactNode;
}) => (
  <header className="screen-head">
    <div className="titles">
      {eyebrow && <div className="small muted">{eyebrow}</div>}
      <h1>{title}</h1>
      {description && <p className="lede">{description}</p>}
    </div>
    {actions && <div className="head-actions">{actions}</div>}
  </header>
);
const RedeMetrics = ({ children }: { children: ReactNode }) => <div className="metrics">{children}</div>;
const RedeMetric = ({ label, value, note, tone }: { label: string; value: ReactNode; note?: ReactNode; tone?: "attn" | "risk" }) => (
  <article className={`metric${tone ? ` ${tone}` : ""}`}>
    <div className="m-label">{label}</div>
    <div className="m-value">{value}</div>
    {note && <div className="m-note">{note}</div>}
  </article>
);

type ProviderMetric = {
  provider: string;
  hour_start: string;
  request_count: number;
  failure_count: number;
  total_ms: number;
  max_ms: number;
};
const JOB_QUEUE_CHECKS: Record<string, string> = {
  notificacoes: "notifications_pending",
  resumos: "monthly_reports_pending",
  repasses: "payouts_pending",
  asaas_webhook_worker: "asaas_webhooks_pending",
  boletos: "boleto_issuance_pending",
  bureau: "bureau_pending",
  importacoes: "imports_pending",
  store_webhooks: "store_webhooks_pending",
};
const AI_QUEUE_CHECKS = [
  ["ai_reviews_pending", "Pareceres disponíveis"],
  ["statement_extractions_pending", "Extratos disponíveis"],
] as const;
const WEBHOOK_ANOMALIES: Record<string, string> = {
  event_id_payload_mismatch: "ID de evento reutilizado com dados diferentes",
  payment_received_status_pending: "Pagamento recebido, mas status pendente",
  payment_mismatch: "Pagamento divergente da cobrança",
  invalid_provider_fee: "Tarifa Asaas inválida",
  invalid_payment_date: "Data de pagamento inválida",
  transfer_amount_mismatch: "Valor da transferência divergente",
  invalid_transfer_fee: "Tarifa da transferência inválida",
  pix_automatic_authorization_unmatched: "Autorização Pix Automático sem vínculo",
};

export default async function OperatorHealthPage() {
  const { client } = await requireOperator();
  // eslint-disable-next-line react-hooks/purity
  const now = Date.now();
  const providerWindowStart = new Date((Math.floor(now / 3_600_000) - 23) * 3_600_000).toISOString();
  const [beatsResult, checksResult, failuresResult, storesResult, anomaliesResult, providerResult] = await Promise.all([
    client.from("system_heartbeats").select("job, last_run_at, last_ok_at, last_error, details"),
    client.rpc("system_health"),
    client.from("system_heartbeat_failures").select("id, job, error, created_at").order("id", { ascending: false }).limit(30),
    client.from("stores").select("id", { count: "exact", head: true }).eq("active", true).is("payout_method", null),
    client
      .from("asaas_webhook_anomalies")
      .select("id, reason, recorded_event_type, recorded_remote_id, received_event_type, received_remote_id, details, created_at")
      .order("created_at", { ascending: false })
      .limit(20),
    client
      .from("provider_request_metrics")
      .select("provider, hour_start, request_count, failure_count, total_ms, max_ms")
      .gte("hour_start", providerWindowStart)
      .order("hour_start", { ascending: false }),
  ]);
  const { data: beats, error: beatsError } = beatsResult;
  const { data: checks, error: checksError } = checksResult;
  const { data: failures, error: failuresError } = failuresResult;
  const { count: storesWithoutAccount, error: storesError } = storesResult;
  const { data: anomalies, error: anomaliesError } = anomaliesResult;
  const { data: providerMetrics, error: providerError } = providerResult;
  const heartbeats = (beats ?? []) as Heartbeat[];
  const byJob = new Map(heartbeats.map((beat) => [beat.job, beat]));
  const paused = !beatsError && cronPaused(heartbeats);
  const asaasEnabled = process.env.ASAAS_ENABLED === "true";
  const requiredJobs = requiredHeartbeatJobs({
    monthlyReports: monthlyReportsScheduled(),
    ai: aiReviewConfigured(),
    asaasEnabled,
    asaasConfigured: Boolean(getBankConfig()),
    bureau: bureauConfigured(),
    storeWebhooks: process.env.STORE_WEBHOOKS_ENABLED === "true",
    vision: Boolean(process.env.VISION_URL && process.env.VISION_TOKEN),
  });
  const problems = new Map((beatsError ? [] : heartbeatProblems(heartbeats, now, requiredJobs)).map((item) => [item.job, item.problem]));
  const configProblem = asaasConfigurationProblem(asaasEnabled, Boolean(getBankConfig()));
  if (configProblem && !paused) problems.set("asaas_config", "configuração inválida");
  else problems.delete("asaas_config");
  const queues = ((checks ?? []) as { check_key: string; item_count: number }[]).map((row) => ({
    ...row,
    count: Number(row.item_count),
    meta: HEALTH_CHECKS[row.check_key],
  }));
  const offsiteMissing = backupOffsiteWarning(byJob.get("backup")?.details?.info);
  const dataErrors = [beatsError, checksError, failuresError, storesError, anomaliesError, providerError].filter(Boolean).length;
  const alertQueues = queues.filter((row) => row.count > 0 && row.meta?.alert).length;
  const attention =
    alertQueues +
    problems.size +
    (storesWithoutAccount ? 1 : 0) +
    (offsiteMissing && !problems.has("backup") ? 1 : 0) +
    (anomalies?.length ? 1 : 0) +
    dataErrors;
  const jobs = Object.entries(HEARTBEAT_LIMITS).sort(([a], [b]) => Number(problems.has(b)) - Number(problems.has(a)));
  const inOrder = beatsError
    ? 0
    : jobs.filter(([job, limit]) => scheduledHeartbeat(job, requiredJobs) && !problems.has(job) && (byJob.has(job) || !limit.optional))
        .length;
  const backlogChecks = new Set([...Object.values(JOB_QUEUE_CHECKS), ...AI_QUEUE_CHECKS.map(([key]) => key)]);
  const pendingQueues = queues.filter((row) => row.count > 0 && !backlogChecks.has(row.check_key) && row.meta);
  const alertChannels = ["email", "whatsapp"]
    .map((key) => ({ key, label: key === "email" ? "E-mail" : "WhatsApp", state: byJob.get("alerta")?.details?.[key] }))
    .filter((item) => typeof item.state === "string");

  if (false)
    return (
      <AdminScreen>
        <ProtoHead
          title="Monitoramento do sistema"
          lede="Saúde das peças que o painel usa. Se algo cair, aparece aqui antes de virar reclamação de loja."
          actions={
            <Link className="btn btn-primary" href="/operador/saude">
              <RefreshCw size={14} aria-hidden="true" /> Atualizar
            </Link>
          }
        />
        <div className="metrics">
          <ProtoMetric
            label="Pontos de atenção"
            value={attention}
            note={dataErrors ? `${dataErrors} consulta(s) indisponível(is)` : "Filas, rotinas e integrações"}
            tone={attention ? "attn" : undefined}
          />
          <ProtoMetric
            label="Rotinas em dia"
            value={beatsError ? "—" : `${inOrder} de ${jobs.length}`}
            note={paused ? "Rotinas pausadas" : "Última execução no intervalo"}
          />
          <ProtoMetric label="Filas com alerta" value={checksError ? "—" : alertQueues} note="Itens aguardando tratamento" />
          <ProtoMetric label="Divergências Asaas" value={anomaliesError ? "—" : (anomalies?.length ?? 0)} note="Eventos recentes" />
        </div>
        <ProtoCard title="Serviços" subtitle="Estado atual das rotinas e integrações">
          <div className="table-wrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Serviço</th>
                  <th>Situação</th>
                  <th>Detalhe</th>
                </tr>
              </thead>
              <tbody>
                {jobs.slice(0, 12).map(([job, limit]) => (
                  <tr key={job}>
                    <td className="cell-main">{limit.label}</td>
                    <td>
                      <AdminBadge tone={problems.has(job) ? "danger" : "success"}>{problems.get(job) ?? "No ar"}</AdminBadge>
                    </td>
                    <td className="muted">
                      {byJob.get(job)?.last_ok_at ? `Último sucesso ${formatDateTime(byJob.get(job)!.last_ok_at!)}` : "Indisponível"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </ProtoCard>
      </AdminScreen>
    );
  return (
    <AdminScreen>
      <div className="rede-screen">
        <AdminLiveRefresh seconds={60} />
        <RedeHead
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
        <RedeMetrics>
          <RedeMetric
            label="Pontos de atenção"
            value={attention}
            note={dataErrors ? `${dataErrors} consulta(s) indisponível(is)` : "Filas, rotinas, integrações e avisos"}
            tone={attention ? "attn" : undefined}
          />
          <RedeMetric
            label="Rotinas em dia"
            value={beatsError ? "—" : `${inOrder} de ${jobs.length}`}
            note={paused ? "Rotinas pausadas para manutenção" : "Última execução comparada ao intervalo esperado"}
          />
          <RedeMetric label="Filas com alerta" value={checksError ? "—" : alertQueues} note="Itens aguardando tratamento" />
          <RedeMetric
            label="Divergências Asaas"
            value={anomaliesError ? "—" : (anomalies?.length ?? 0)}
            note="Eventos recentes sem liquidação automática"
          />
        </RedeMetrics>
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

        <div className="grid-2">
          <AdminPanel title="Filas que precisam de atenção" description="Itens que aguardam uma ação operacional.">
            {checksError ? (
              <AdminAlert tone="danger">Não foi possível consultar as filas.</AdminAlert>
            ) : !pendingQueues.length && !storesWithoutAccount ? (
              <AdminEmpty title="Nenhuma fila com itens pendentes" />
            ) : (
              <ul className="a2-health-list">
                {storesError ? (
                  <li>
                    <AdminBadge tone="warning">Indisponível</AdminBadge>
                    <span>Consulta de lojas sem conta de recebimento.</span>
                  </li>
                ) : (
                  Boolean(storesWithoutAccount) && (
                    <li>
                      <AdminBadge tone="danger">{storesWithoutAccount}</AdminBadge>
                      <span>
                        <Link className="a2-text-link" href="/operador/lojas?filtro=incompleto">
                          Lojas ativas sem conta de recebimento
                        </Link>
                        <small>As antecipações ficam travadas até o cadastro da conta.</small>
                      </span>
                    </li>
                  )
                )}
                {pendingQueues.map((row) => (
                  <li key={row.check_key}>
                    <AdminBadge tone={row.meta?.alert ? "warning" : "info"}>{row.count}</AdminBadge>
                    <span>
                      <Link className="a2-text-link" href={row.meta!.href}>
                        {row.meta!.label}
                      </Link>
                      <small>{row.meta!.action}</small>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </AdminPanel>
          <AdminPanel title="Falhas recentes" description="Últimas 30 falhas registradas pelas rotinas.">
            {failuresError ? (
              <AdminAlert tone="danger">Não foi possível consultar o histórico de falhas.</AdminAlert>
            ) : !failures?.length ? (
              <AdminEmpty title="Nenhuma falha registrada" />
            ) : (
              <AdminTable label="Falhas de rotinas">
                <thead>
                  <tr>
                    <th>Rotina</th>
                    <th>Data</th>
                    <th>Erro</th>
                  </tr>
                </thead>
                <tbody>
                  {failures.map((row) => (
                    <tr key={row.id}>
                      <td>{HEARTBEAT_LIMITS[row.job]?.label ?? (row.job === "app" ? "Erro no servidor" : row.job)}</td>
                      <td>{formatDateTime(row.created_at)}</td>
                      <td>{row.error ?? "Erro não informado"}</td>
                    </tr>
                  ))}
                </tbody>
              </AdminTable>
            )}
          </AdminPanel>
        </div>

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
                      Esperado a cada{" "}
                      {limit.maxAgeMinutes >= 60 ? `${Math.round(limit.maxAgeMinutes / 60)} h` : `${limit.maxAgeMinutes} min`}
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
        <AdminPanel
          title="Avisos do sistema"
          description={`Último envio: ${typeof byJob.get("alerta")?.details?.sent_at === "string" ? formatDateTime(byJob.get("alerta")!.details!.sent_at as string) : "ainda não registrado"}`}
        >
          {alertChannels.length ? (
            <AdminTable label="Canais de aviso">
              <thead>
                <tr>
                  <th>Canal</th>
                  <th>Resultado</th>
                </tr>
              </thead>
              <tbody>
                {alertChannels.map(({ key, label, state }) => (
                  <tr key={key}>
                    <td>{label}</td>
                    <td>
                      {state === "sent"
                        ? "Enviado"
                        : state === "partial"
                          ? "Envio parcial"
                          : state === "failed"
                            ? "Falhou"
                            : state === "unavailable"
                              ? "Canal ou destino indisponível"
                              : String(state)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </AdminTable>
          ) : (
            <AdminEmpty title="Nenhum envio de aviso registrado" />
          )}
          <p className="a2-muted">
            Falhas, atrasos e filas marcadas como alerta geram avisos pelos canais configurados. O sistema reavalia o aviso após seis horas
            quando algum envio é confirmado.
          </p>
        </AdminPanel>
      </div>
    </AdminScreen>
  );
}
