import Link from "next/link";
import type { ReactNode } from "react";
import { PageHeader } from "@/components/ui/page-header";
import { RefreshCw } from "lucide-react";
import { AutoRefresh } from "@/components/auto-refresh";
import { ErrorNote } from "@/components/ui";
import { aiBatchSummary, asaasConfigurationProblem, cronPaused, HEALTH_CHECKS, HEARTBEAT_LIMITS, heartbeatDuration, heartbeatProblems, monthlyReportsScheduled, requiredHeartbeatJobs, scheduledHeartbeat, type Heartbeat } from "@/lib/health";
import { getBankConfig } from "@/lib/bank/asaas";
import { bureauConfigured } from "@/lib/bureau/ecredpro";
import { requireOperator } from "@/lib/operator/context";
import { formatDateTime } from "@/lib/ui/labels";
import { aiReviewConfigured } from "@/lib/ai/credit-review";
import { PROVIDERS } from "@/lib/provider-observability";
import "./saude.css";

const ALERT_CHANNEL_LABELS = { email: "E-mail", whatsapp: "WhatsApp" } as const;
const ALERT_DELIVERY_LABELS = new Map([
  ["sent", "Enviado"],
  ["partial", "Envio parcial"],
  ["failed", "Falhou"],
  ["unavailable", "Canal ou destino indisponível"],
]);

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
  payment_received_status_pending: "Asaas recebeu o pagamento, mas o status ainda não confirma",
  payment_mismatch: "Pagamento divergente da cobrança",
  invalid_provider_fee: "Tarifa informada pelo Asaas inválida",
  invalid_payment_date: "Data de pagamento inválida",
  transfer_amount_mismatch: "Valor da transferência divergente",
  invalid_transfer_fee: "Tarifa da transferência inválida",
  pix_automatic_authorization_unmatched: "Autorização Pix Automático sem vínculo local",
};

type ProviderMetric = {
  provider: string;
  hour_start: string;
  request_count: number;
  failure_count: number;
  total_ms: number;
  max_ms: number;
};

function ScrollableHistory({ label, children }: { label: string; children: ReactNode }) {
  return <div className="sd-history-scroll" role="region" aria-label={label} tabIndex={0}>
    <ol className="timeline">{children}</ol>
  </div>;
}

function ProviderHealth({ rows, unavailable }: { rows: ProviderMetric[]; unavailable: boolean }) {
  return <section className="ob-card" aria-labelledby="sd-providers">
    <div className="ob-head"><div><h2 id="sd-providers">Integrações externas</h2><p>Hora atual e 23 anteriores. Tempo até a resposta HTTP e falhas de rede ou respostas com erro.</p></div></div>
    {unavailable ? <p className="ob-ghost" role="alert">Não foi possível consultar as métricas das integrações.</p> :
      <ul className="sd-routine-list">{Object.entries(PROVIDERS).map(([provider, label]) => {
        const history = rows.filter((row) => row.provider === provider);
        const requests = history.reduce((sum, row) => sum + row.request_count, 0);
        const failures = history.reduce((sum, row) => sum + row.failure_count, 0);
        const totalMs = history.reduce((sum, row) => sum + row.total_ms, 0);
        return <li key={provider} className="sd-tile">
          <strong>{label}</strong>
          {requests === 0 ? <small>Sem chamadas registradas nesse período.</small> : <>
            <dl>
              <div><dt>Chamadas</dt><dd>{requests}</dd></div>
              <div><dt>Falhas</dt><dd>{failures}</dd></div>
              <div><dt>Latência média</dt><dd>{Math.round(totalMs / requests)} ms</dd></div>
            </dl>
            <details className="sd-info">
              <summary>Histórico por hora</summary>
              <ScrollableHistory label={`Histórico por hora de ${label}`}>
                {history.map((row) => <li key={row.hour_start}>
                  <strong>{formatDateTime(row.hour_start)}</strong>
                  <small>{row.request_count} chamadas · {row.failure_count} falhas</small>
                  <span>{Math.round(row.total_ms / row.request_count)} ms em média · pico de {row.max_ms} ms</span>
                </li>)}
              </ScrollableHistory>
            </details>
          </>}
        </li>;
      })}</ul>}
  </section>;
}

/** Routine panel: every scheduled job with how old its last success is against the limit, plus the queues that need a person. */
export default async function OperatorHealthPage() {
  const { client } = await requireOperator();
  // Read once per request because the panel reports the current hour and includes 23 previous buckets.
  // eslint-disable-next-line react-hooks/purity
  const now = Date.now();
  const providerWindowStart = new Date((Math.floor(now / 3_600_000) - 23) * 3_600_000).toISOString();
  const [{ data: beats, error: beatsError }, { data: checks, error: checksError }, { data: failures, error: failuresError }, { count: storesWithoutAccount, error: storesWithoutAccountError }, { data: anomalies, error: anomalyError }, { data: providerMetrics, error: providerMetricsError }] = await Promise.all([
    client.from("system_heartbeats").select("job, last_run_at, last_ok_at, last_error, details"),
    client.rpc("system_health"),
    client.from("system_heartbeat_failures").select("id, job, error, created_at").order("id", { ascending: false }).limit(30),
    client.from("stores").select("id", { count: "exact", head: true }).eq("active", true).is("payout_method", null),
    client.from("asaas_webhook_anomalies").select("id, reason, recorded_event_type, recorded_remote_id, received_event_type, received_remote_id, details, created_at").order("created_at", { ascending: false }).limit(20),
    client.from("provider_request_metrics").select("provider, hour_start, request_count, failure_count, total_ms, max_ms").gte("hour_start", providerWindowStart).order("hour_start", { ascending: false }),
  ]);
  const heartbeats = ((beats ?? []) as Heartbeat[]);
  const byJob = new Map(heartbeats.map((beat) => [beat.job, beat]));
  const paused = !beatsError && cronPaused(heartbeats);
  const asaasEnabled = process.env.ASAAS_ENABLED === "true";
  const asaasConfigured = Boolean(getBankConfig());
  const requiredJobs = requiredHeartbeatJobs({
    monthlyReports: monthlyReportsScheduled(),
    ai: aiReviewConfigured(), asaasEnabled, asaasConfigured, bureau: bureauConfigured(),
    storeWebhooks: process.env.STORE_WEBHOOKS_ENABLED === "true", vision: Boolean(process.env.VISION_URL && process.env.VISION_TOKEN),
  });
  const problems = new Map((beatsError ? [] : heartbeatProblems(heartbeats, now, requiredJobs)).map((item) => [item.job, item.problem]));
  const asaasConfigProblem = asaasConfigurationProblem(asaasEnabled, asaasConfigured);
  if (asaasConfigProblem && !paused) problems.set("asaas_config", "configuração inválida");
  else problems.delete("asaas_config");
  const queues = ((checks ?? []) as { check_key: string; item_count: number }[]).map((row) => ({ ...row, count: Number(row.item_count), meta: HEALTH_CHECKS[row.check_key] }));
  const offsiteMissing = String(byJob.get("backup")?.details?.info ?? "").includes("offsite=not_configured");
  const healthDataErrors = [beatsError, checksError, failuresError, storesWithoutAccountError, anomalyError, providerMetricsError].filter(Boolean).length;
  const attention = queues.filter((row) => row.count > 0 && row.meta?.alert).length + problems.size + (storesWithoutAccount ? 1 : 0) + (offsiteMissing && !problems.has("backup") ? 1 : 0) + (anomalies?.length ? 1 : 0) + healthDataErrors;
  const alert = byJob.get("alerta");
  const alertChannels = Object.entries(ALERT_CHANNEL_LABELS).flatMap(([key, label]) => {
    const state = alert?.details?.[key];
    const status = typeof state === "string" ? ALERT_DELIVERY_LABELS.get(state) : undefined;
    return status ? [{ label, status }] : [];
  });
  const backlogChecks = new Set([...Object.values(JOB_QUEUE_CHECKS), ...AI_QUEUE_CHECKS.map(([key]) => key)]);
  const pendingQueues = queues.filter((row) => row.count > 0 && !backlogChecks.has(row.check_key));
  const jobs = Object.entries(HEARTBEAT_LIMITS).sort(([a], [b]) => Number(problems.has(b)) - Number(problems.has(a)));
  const inOrder = beatsError ? 0 : jobs.filter(([job, limit]) => scheduledHeartbeat(job, requiredJobs) && !problems.has(job)
    && (byJob.has(job) || !limit.optional)).length;

  return <div className="page-content ob-page">
    {/* The panel looks again every minute: the dot stays on while the page is watching. */}
    <AutoRefresh seconds={60} />
    <PageHeader title="Monitoramento do sistema" lead={<p>Sistema</p>} actions={<>
      <Link className="ob-btn" href="/operador/entregas" prefetch={false}>Entregas e recuperação</Link>
      <Link className="ob-btn is-dark" href="/operador/saude" prefetch={false}><span className="ob-btn-icon"><RefreshCw size={14} aria-hidden="true" /></span>Atualizar agora</Link>
    </>} />
    <p className="ob-quiet"><span className="om-live" aria-hidden="true" /> Ao vivo, verificado em {formatDateTime(new Date(now).toISOString())}.</p>
    {healthDataErrors > 0 && <ErrorNote retry>Não foi possível carregar todos os dados de saúde. As áreas indisponíveis estão identificadas abaixo.</ErrorNote>}
    {offsiteMissing && <div className="info-banner" role="status">O backup está no servidor. Falta configurar uma cópia externa para proteção em caso de perda do VPS.</div>}

    <section className="ob-card" aria-label="Resumo">
      <div className="ob-head"><h2>{attention ? "Pontos de atenção" : "Tudo em ordem"}</h2><strong className="ob-label">{attention}</strong></div>
      <p className="ob-quiet">{beatsError ? "Rotinas indisponíveis." : paused ? "Rotinas do aplicativo pausadas para manutenção." : inOrder + " de " + jobs.length + " rotinas em dia."}</p>
    </section>
    {alert?.last_error && <p className="form-error" role="status">O último aviso do sistema falhou. Haverá nova tentativa na próxima verificação.</p>}

    <div className="ob-grid sd-bottom">
      <section className="ob-card" aria-labelledby="sd-queues"><div className="ob-head"><div><h2 id="sd-queues">Filas que precisam de atenção</h2></div></div>
        <ul className="ob-list">{storesWithoutAccountError ? <li><div><span className="ob-txt"><strong>Lojas sem conta de recebimento: indisponível</strong><small>Não foi possível consultar esse dado.</small></span></div></li> : Boolean(storesWithoutAccount) && <li><Link href="/operador/lojas?filtro=incompleto"><span className="ob-txt"><strong>Lojas ativas sem conta de recebimento: {storesWithoutAccount}</strong><small>As antecipações dessas lojas ficam travadas até o cadastro da conta.</small></span><span className="ob-arrow" aria-hidden="true">→</span></Link></li>}
          {!checksError && pendingQueues.map((row) => <li key={row.check_key}>{row.count > 0 && row.meta ? <Link href={row.meta.href}><span className="ob-txt"><strong>{row.meta.label}: {row.count}</strong><small>{row.meta.action}{!row.meta.alert ? " · informativo" : ""}</small></span><span className="ob-arrow" aria-hidden="true">→</span></Link>
            : <div><span className="ob-txt"><strong>{row.check_key}: {row.count}</strong></span></div>}</li>)}</ul>
        {checksError && <p className="ob-ghost" role="alert">Não foi possível consultar as filas.</p>}
        {!checksError && !storesWithoutAccountError && pendingQueues.length === 0 && !storesWithoutAccount && <p className="ob-ghost">Nenhuma fila com itens pendentes.</p>}
      </section>
      <section className="ob-card" aria-labelledby="sd-failures"><div className="ob-head"><div><h2 id="sd-failures">Histórico de falhas</h2><p>Últimas 30 falhas registradas pelas rotinas</p></div><span className="ob-label">{failuresError ? "—" : (failures ?? []).length}</span></div>
        {failuresError ? <p className="ob-ghost" role="alert">Não foi possível consultar o histórico de falhas.</p> : (failures ?? []).length === 0 ? <p className="ob-ghost">Nenhuma falha registrada. Quando uma rotina falhar, o erro aparece aqui com data e hora.</p> : <ScrollableHistory label="Falhas registradas">{(failures ?? []).map((row) => <li key={row.id}><strong>{HEARTBEAT_LIMITS[row.job]?.label ?? (row.job === "app" ? "Erro no servidor" : row.job)}</strong><small>{formatDateTime(row.created_at)}</small><span>{row.error ?? "erro não informado"}</span></li>)}</ScrollableHistory>}
      </section>
    </div>
    <ProviderHealth rows={providerMetrics ?? []} unavailable={Boolean(providerMetricsError)} />
    <section className="ob-card" aria-labelledby="sd-asaas-anomalies">
      <div className="ob-head"><div><h2 id="sd-asaas-anomalies">Divergências do Asaas</h2><p>Eventos reconhecidos que não foram liquidados automaticamente.</p></div><span className="ob-label">{anomalyError ? "—" : anomalies?.length ?? 0}</span></div>
      {anomalyError ? <p className="ob-ghost" role="alert">Não foi possível consultar as divergências do Asaas.</p> : !anomalies?.length ? <p className="ob-ghost">Nenhuma divergência recente.</p> : <ScrollableHistory label="Divergências registradas no Asaas">{anomalies.map((row) => <li key={row.id}><strong>{WEBHOOK_ANOMALIES[row.reason] ?? row.reason}</strong><small>Asaas: {row.recorded_remote_id} → {row.received_remote_id} · {row.recorded_event_type} → {row.received_event_type} · {formatDateTime(row.created_at)}</small><span>{row.reason === "pix_automatic_authorization_unmatched" ? "A tentativa de pagamento permanece bloqueada. Confira a autorização no Asaas e cancele-a ou concilie a entrada antes de liberar outra forma de pagamento." : "Confira a cobrança ou transferência no Asaas e reconcilie antes de fazer uma baixa manual."}</span></li>)}</ScrollableHistory>}
    </section>
    <section className="ob-card" aria-labelledby="sd-routines">
      <div className="ob-head"><div><h2 id="sd-routines">Rotinas automáticas</h2></div></div>
      <ul className="sd-routine-list">{beatsError ? <li className="sd-tile is-bad"><div className="sd-head"><i aria-hidden="true" /><strong>Rotinas indisponíveis</strong></div><span className="sd-state">Não foi possível consultar os registros de execução.</span></li> : jobs.map(([job, limit]) => {
        const beat = byJob.get(job);
        const problem = problems.get(job);
        const jobPaused = paused && job !== "backup";
        const waiting = !scheduledHeartbeat(job, requiredJobs) || (!beat && limit.optional && !requiredJobs.has(job));
        const firstPixRun = job === "pix_automatico" && !beat && !waiting;
        const duration = heartbeatDuration(beat?.details);
        const pixEligible = beat?.details?.issuance_eligible;
        const queueCheck = JOB_QUEUE_CHECKS[job];
        const queueFields = job === "analise_ia" ? AI_QUEUE_CHECKS
          : queueCheck ? [[queueCheck, job === "boletos" ? "Aguardando emissão" : job === "resumos" ? "Resumos elegíveis" : "Itens na fila"]] : [];
        const info = beat?.details && typeof beat.details === "object" ? Object.entries(beat.details).filter(([key, value]) => key !== "duration_ms" && key !== "issuance_eligible" && value !== null && value !== "").map(([key, value]) => `${key}: ${String(value)}`).join(" · ") : "";
        return <li key={job} className={`sd-tile ${jobPaused || waiting || firstPixRun ? "is-waiting" : problem ? "is-bad" : "is-ok"}`}>
          <div className="sd-head"><i aria-hidden="true" /><strong>{limit.label}</strong></div>
          <span className="sd-state">{jobPaused ? "Pausada" : waiting ? "Aguardando configuração" : firstPixRun ? "Aguardando primeira execução" : problem ?? "Em dia"}</span>
          <dl><div><dt>Última execução</dt><dd>{beat ? formatDateTime(beat.last_run_at) : "—"}</dd></div><div><dt>Último sucesso</dt><dd>{beat?.last_ok_at ? formatDateTime(beat.last_ok_at) : "—"}</dd></div>
            {duration && <div><dt>Duração da última execução</dt><dd>{duration}</dd></div>}
            {job === "pix_automatico" && beat && <div><dt>Elegíveis na última execução</dt><dd>{typeof pixEligible === "number" && Number.isSafeInteger(pixEligible) && pixEligible >= 0 ? pixEligible : "Indisponível"}</dd></div>}
            {queueFields.map(([key, label]) => {
              const count = checksError ? undefined : queues.find((row) => row.check_key === key)?.item_count;
              return <div key={key}><dt>{label}</dt><dd>{typeof count === "number" && Number.isSafeInteger(count) && count >= 0 ? count : "Indisponível"}</dd></div>;
            })}
          </dl>
          <small>Esperado a cada {limit.maxAgeMinutes >= 60 ? `${Math.round(limit.maxAgeMinutes / 60)} h` : `${limit.maxAgeMinutes} min`}</small>
          {job === "analise_ia" && beat?.details && aiBatchSummary(beat.details).map(line => <small key={line}>{line}</small>)}
          {info && <details className="sd-info"><summary>Detalhes técnicos</summary><small>{info.slice(0, 300)}</small></details>}
        </li>;
      })}</ul>
    </section>

    <details className="ob-card ob-fold">
      <summary className="disclosure-button">Avisos do sistema</summary>
      <div className="ob-fold-content">
        <p className="ob-quiet">Último envio {typeof alert?.details?.sent_at === "string" ? formatDateTime(alert.details.sent_at) : "ainda não registrado"}.</p>
        {alertChannels.length > 0 && <ul className="ob-list">{alertChannels.map(({ label, status }) => <li key={label}><div><span className="ob-txt"><strong>{label}</strong><small>{status}</small></span></div></li>)}</ul>}
        <p className="ob-quiet">Falhas, atrasos e filas marcadas como alerta geram avisos por e-mail e WhatsApp nos canais configurados. O mesmo aviso é reavaliado após 6 horas quando algum envio é confirmado.</p>
      </div>
    </details>
  </div>;
}
