import "server-only";

/** Queues that need a person. `alert` items trigger the operator e-mail; the others are informative. */
export const HEALTH_CHECKS: Record<string, { label: string; action: string; href: string; alert: boolean }> = {
  payouts_failed: { label: "Antecipações com falha", action: "Revisar e reenviar", href: "/operador/repasses?filtro=falhas", alert: true },
  payouts_stuck: { label: "Antecipações em processamento há mais de 1 h", action: "Conferir no extrato do banco", href: "/operador/repasses?filtro=processando", alert: true },
  advances_waiting: { label: "Antecipações esperando aprovação há mais de 20 h", action: "Aprovar em Antecipações", href: "/operador/repasses", alert: true },
  payout_events_unmatched: { label: "Confirmações do banco sem antecipação correspondente", action: "Conferir na conciliação", href: "/operador/conciliacao?tipo=payout_event", alert: true },
  payments_unknown_charge: { label: "Pagamentos de cobrança desconhecida", action: "Identificar o pagador na conciliação", href: "/operador/conciliacao?tipo=unknown_charge", alert: true },
  payments_duplicate: { label: "Pagamentos em duplicidade", action: "Devolver ou creditar o cliente", href: "/operador/conciliacao?tipo=duplicate_payment", alert: true },
  notifications_failed: { label: "Lembretes com falha", action: "Reagendar", href: "/operador/cobrancas/lembretes?filtro=falhas", alert: true },
  notifications_stuck: { label: "Lembretes enviando há mais de 1 h", action: "Conferir canal de envio", href: "/operador/cobrancas/lembretes?filtro=enviando", alert: true },
  customer_notices_failed: { label: "Avisos de pré-aprovação ou indicação com falha ou resultado incerto", action: "Conferir a rotina e os canais; resultado incerto não deve ser reenviado", href: "/operador/saude", alert: true },
  customer_notices_stuck: { label: "Avisos de pré-aprovação ou indicação enviando há mais de 1 h", action: "Conferir a rotina e os canais", href: "/operador/saude", alert: true },
  push_due_failed: { label: "Push de vencimento com falha ou resultado incerto", action: "Conferir o canal; resultado incerto não deve ser reenviado", href: "/operador/saude", alert: true },
  push_due_stuck: { label: "Push de vencimento enviando há mais de 1 h", action: "Conferir a rotina e o canal", href: "/operador/saude", alert: true },
  payments_review: { label: "Pagamentos em revisão (7 dias)", action: "Conferir na conciliação", href: "/operador/conciliacao", alert: true },
  stores_blocked: { label: "Lojas bloqueadas por setup", action: "Acompanhar mensalidades", href: "/operador/mensalidades", alert: false },
};

/** Expected cadence of each background job. A heartbeat older than this is a problem. */
export const HEARTBEAT_LIMITS: Record<string, { label: string; maxAgeMinutes: number; optional?: boolean }> = {
  resumos: { label: "Resumos mensais por e-mail", maxAgeMinutes: 10, optional: true },
  notificacoes: { label: "Cron de lembretes e mensalidades", maxAgeMinutes: 10 },
  repasses: { label: "Envio das antecipações", maxAgeMinutes: 10, optional: true },
  backup: { label: "Backup diário do banco", maxAgeMinutes: 26 * 60 },
  saude: { label: "Verificação de saúde", maxAgeMinutes: 30 },
  retencao: { label: "Retenção de arquivos aprovada", maxAgeMinutes: 30 },
  importacoes: { label: "Importações em segundo plano", maxAgeMinutes: 10 },
  store_webhooks: { label: "Entrega de webhooks das lojas", maxAgeMinutes: 10, optional: true },
  analise_ia: { label: "Parecer da IA nas fichas", maxAgeMinutes: 10, optional: true },
  vision: { label: "OCR e validação de identidade", maxAgeMinutes: 30, optional: true },
  asaas_config: { label: "Configuração do Asaas", maxAgeMinutes: 15, optional: true },
  asaas_webhook: { label: "Webhook do Asaas", maxAgeMinutes: 15, optional: true },
  asaas_webhook_worker: { label: "Processamento do webhook Asaas", maxAgeMinutes: 10, optional: true },
  bureau: { label: "Consultas de crédito (bureau)", maxAgeMinutes: 10, optional: true },
  boletos: { label: "Boletos do carnê", maxAgeMinutes: 10, optional: true },
  pix_automatico: { label: "Débitos do Pix Automático", maxAgeMinutes: 70, optional: true },
};

HEARTBEAT_LIMITS.identity_capture_cleanup = { label: "Limpeza de capturas de identidade", maxAgeMinutes: 30 };

/** Jobs that only run with the Asaas integration on; without it their heartbeat is not expected. */
const BANK_JOBS = ["repasses", "boletos", "pix_automatico", "asaas_webhook_worker"];
const CONFIGURED_ROUTINES = new Set([...BANK_JOBS, "analise_ia", "bureau", "store_webhooks", "vision", "resumos"]);

export function monthlyReportsConfigured() {
  return Boolean(process.env.RESEND_API_KEY && process.env.RESEND_FROM_EMAIL);
}

export function monthlyReportsScheduled() {
  return monthlyReportsConfigured() && process.env.MONTHLY_REPORTS_SCHEDULED !== "false";
}

export function requiredHeartbeatJobs({
  ai, asaasEnabled, asaasConfigured, bureau, storeWebhooks, vision, monthlyReports,
}: {
  ai: boolean;
  asaasEnabled: boolean;
  asaasConfigured: boolean;
  bureau: boolean;
  storeWebhooks: boolean;
  vision: boolean;
  monthlyReports: boolean;
}) {
  const jobs = new Set(asaasEnabled && asaasConfigured ? BANK_JOBS : []);
  if (ai) jobs.add("analise_ia");
  if (asaasEnabled) jobs.add("asaas_config");
  if (bureau) jobs.add("bureau");
  if (storeWebhooks) jobs.add("store_webhooks");
  if (vision) jobs.add("vision");
  if (monthlyReports) jobs.add("resumos");
  return jobs;
}

export function scheduledHeartbeat(job: string, requiredJobs: ReadonlySet<string>) {
  return !CONFIGURED_ROUTINES.has(job) || requiredJobs.has(job);
}

export const ASAAS_WEBHOOK_STALE_AFTER_MINUTES = 15;
export const HEALTH_ALERT_INTERVAL_MS = 6 * 60 * 60 * 1000;
export type HealthAlertDelivery = "sent" | "partial" | "failed" | "unavailable";

/** Suppress repeat alerts only after a successful recent delivery of the same problem set. */
export function shouldSuppressHealthAlert(
  previous: Pick<Heartbeat, "last_error" | "details"> | null | undefined,
  signature: string,
  now = Date.now(),
) {
  if (!previous || previous.last_error || !signature || String(previous.details?.signature ?? "") !== signature) return false;
  const sentAt = Date.parse(String(previous.details?.sent_at ?? ""));
  const age = now - sentAt;
  return Number.isFinite(sentAt) && age >= 0 && age < HEALTH_ALERT_INTERVAL_MS;
}

export function staleAsaasWebhookProblem(receivedAt: string | null, now = Date.now()) {
  if (!receivedAt) return null;
  const age = now - Date.parse(receivedAt);
  return Number.isFinite(age) && age > ASAAS_WEBHOOK_STALE_AFTER_MINUTES * 60_000 ? "pending_events_over_15m" : null;
}

export function notificationHeartbeatError(input: { channelCount: number; failed: number; feeFailed: boolean; overdueRemindersFailed?: boolean; promiseReminderClaimFailed?: boolean; failedRoutines?: string[] }) {
  return [input.feeFailed && "fees_failed", input.channelCount === 0 && "no_channel_available", input.failed > 0 && "delivery_failed",
    input.overdueRemindersFailed && "overdue_reminders_failed", input.promiseReminderClaimFailed && "promise_reminders_claim_failed",
    ...(input.failedRoutines ?? []).map((name) => `${name}_failed`)]
    .filter(Boolean).join(",") || null;
}

export function asaasConfigurationProblem(enabled: boolean, configured: boolean) {
  return enabled && !configured ? "asaas_configuration_invalid" : null;
}

export type Heartbeat = { job: string; last_run_at: string; last_ok_at: string | null; last_error: string | null; details: Record<string, unknown> };

export function heartbeatDuration(details?: Heartbeat["details"]) {
  const ms = details?.duration_ms;
  if (typeof ms !== "number" || !Number.isFinite(ms) || ms < 0) return null;
  return ms < 1000 ? `${ms} ms` : `${(ms / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 2 })} s`;
}

export function aiBatchSummary(details: Heartbeat["details"]) {
  return [["extratos", "Extratos"], ["parecer", "Parecer"]].flatMap(([key, label]) => {
    const sampled = details[`${key}_amostrados`];
    const limit = details[`${key}_limite_amostra`];
    const claimed = details[`${key}_reservados`];
    const duration = details[`${key}_ms`];
    if (sampled === null) return [`${label} · amostra da fila indisponível`];
    if (typeof sampled !== "number" || typeof limit !== "number" || typeof claimed !== "number" || typeof duration !== "number") return [];
    const capped = sampled === limit ? " (limite atingido)" : "";
    return [`${label} · ${sampled} na amostra${capped}, ${claimed} reservados, ${(duration / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 2 })} s`];
  });
}

/** Return a safe error code when a heartbeat write fails, including a rejected request. */
export async function heartbeatWriteError(
  write: () => PromiseLike<{ error: { code?: string } | null }>,
): Promise<string | null> {
  try {
    const { error } = await write();
    return error ? error.code || "unknown" : null;
  } catch {
    return "unknown";
  }
}

export function backupOffsiteWarning(info: unknown) {
  // BACKUP_OFFSITE_OPTIONAL=true records the owner's decision to keep backups only on the server.
  if (process.env.BACKUP_OFFSITE_OPTIONAL === "true") return false;
  return typeof info === "string" && /(?:^|\s)offsite=not_configured(?:\s|$)/.test(info);
}

export function cronPaused(heartbeats: Heartbeat[]) {
  return heartbeats.find((heartbeat) => heartbeat.job === "cron_pause")?.details?.paused === true;
}

/** Problems with scheduled jobs. When supplied, requiredJobs represents the full active configuration. */
export function heartbeatProblems(heartbeats: Heartbeat[], now = Date.now(), requiredJobs?: ReadonlySet<string>) {
  const byJob = new Map(heartbeats.map((item) => [item.job, item]));
  const paused = cronPaused(heartbeats);
  return Object.entries(HEARTBEAT_LIMITS).flatMap(([job, limit]) => {
    if (paused && job !== "backup") return [];
    if (requiredJobs && !scheduledHeartbeat(job, requiredJobs)) return [];
    const beat = byJob.get(job);
    // Pix runs only at minute 05 and we have no activation timestamp for its first scheduled run.
    if (!beat && job === "pix_automatico") return [];
    if (!beat) return limit.optional && !requiredJobs?.has(job) ? [] : [{ job, label: limit.label, problem: "nunca executou" }];
    if (beat.last_error) return [{ job, label: limit.label, problem: `falhou: ${beat.last_error}` }];
    if (job === "backup" && backupOffsiteWarning(beat.details?.info)) return [{ job, label: limit.label, problem: "cópia externa não configurada" }];
    const okAt = beat.last_ok_at ? new Date(beat.last_ok_at).getTime() : 0;
    if (now - okAt > limit.maxAgeMinutes * 60_000) return [{ job, label: limit.label, problem: "atrasado" }];
    return [];
  });
}
