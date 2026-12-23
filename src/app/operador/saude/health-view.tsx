import type { ReactNode } from "react";
import {
  asaasConfigurationProblem,
  backupOffsiteWarning,
  cronPaused,
  HEALTH_CHECKS,
  HEARTBEAT_LIMITS,
  heartbeatProblems,
  monthlyReportsScheduled,
  requiredHeartbeatJobs,
  scheduledHeartbeat,
  type Heartbeat,
} from "@/lib/health";
import { getBankConfig } from "@/lib/bank/asaas";
import { bureauConfigured } from "@/lib/bureau/ecredpro";
import { requireOperator } from "@/lib/operator/context";
import { aiReviewConfigured } from "@/lib/ai/credit-review";

export const RedeHead = ({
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

export const RedeMetrics = ({ children }: { children: ReactNode }) => <div className="metrics">{children}</div>;

export const RedeMetric = ({ label, value, note, tone }: { label: string; value: ReactNode; note?: ReactNode; tone?: "attn" | "risk" }) => (
  <article className={`metric${tone ? ` ${tone}` : ""}`}>
    <div className="m-label">{label}</div>
    <div className="m-value">{value}</div>
    {note && <div className="m-note">{note}</div>}
  </article>
);

export type ProviderMetric = {
  provider: string;
  hour_start: string;
  request_count: number;
  failure_count: number;
  total_ms: number;
  max_ms: number;
};

export const JOB_QUEUE_CHECKS: Record<string, string> = {
  notificacoes: "notifications_pending",
  resumos: "monthly_reports_pending",
  repasses: "payouts_pending",
  asaas_webhook_worker: "asaas_webhooks_pending",
  boletos: "boleto_issuance_pending",
  bureau: "bureau_pending",
  importacoes: "imports_pending",
  store_webhooks: "store_webhooks_pending",
};

export const AI_QUEUE_CHECKS = [
  ["ai_reviews_pending", "Pareceres disponíveis"],
  ["statement_extractions_pending", "Extratos disponíveis"],
] as const;

export const WEBHOOK_ANOMALIES: Record<string, string> = {
  event_id_payload_mismatch: "ID de evento reutilizado com dados diferentes",
  payment_received_status_pending: "Pagamento recebido, mas status pendente",
  payment_mismatch: "Pagamento divergente da cobrança",
  invalid_provider_fee: "Tarifa Asaas inválida",
  invalid_payment_date: "Data de pagamento inválida",
  transfer_amount_mismatch: "Valor da transferência divergente",
  invalid_transfer_fee: "Tarifa da transferência inválida",
  pix_automatic_authorization_unmatched: "Autorização Pix Automático sem vínculo",
};

export async function loadHealthView() {
  const { client } = await requireOperator();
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
  return {
    client,
    now,
    providerWindowStart,
    beatsResult,
    checksResult,
    failuresResult,
    storesResult,
    anomaliesResult,
    providerResult,
    beats,
    beatsError,
    checks,
    checksError,
    failures,
    failuresError,
    storesWithoutAccount,
    storesError,
    anomalies,
    anomaliesError,
    providerMetrics,
    providerError,
    heartbeats,
    byJob,
    paused,
    asaasEnabled,
    requiredJobs,
    problems,
    configProblem,
    queues,
    offsiteMissing,
    dataErrors,
    alertQueues,
    attention,
    jobs,
    inOrder,
    backlogChecks,
    pendingQueues,
    alertChannels,
  };
}

export type HealthView = Exclude<Awaited<ReturnType<typeof loadHealthView>>, { early: unknown }>;
