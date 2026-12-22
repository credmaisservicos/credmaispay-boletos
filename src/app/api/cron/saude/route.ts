import { fetchProvider } from "@/lib/provider-observability";
import { NextResponse } from "next/server";
import { getBankConfig } from "@/lib/bank/asaas";
import { asaasRequest, missingRequiredWebhookEvents } from "@/lib/bank/asaas-api";
import { getConnectionState, getEvolutionConfigs, sendTextWithFallback, toWhatsAppNumber } from "@/lib/whatsapp/evolution";
import { ASAAS_WEBHOOK_STALE_AFTER_MINUTES, asaasConfigurationProblem, cronPaused, HEALTH_CHECKS, heartbeatProblems, heartbeatWriteError, monthlyReportsScheduled, requiredHeartbeatJobs, shouldSuppressHealthAlert, staleAsaasWebhookProblem, type HealthAlertDelivery, type Heartbeat } from "@/lib/health";
import { logger } from "@/lib/logger";
import { bearerMatches } from "@/lib/security/secret";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { emailLayout } from "@/lib/email/layout";
import { BodyTooLargeError, readBoundedText } from "@/lib/http/bounded-body";
import { cleanupExpiredStoreSignupDocuments } from "@/lib/store/signup-document-cleanup";
import { aiReviewConfigured } from "@/lib/ai/credit-review";
import { checkVisionReadiness } from "@/lib/vision/readiness";
import { bureauConfigured } from "@/lib/bureau/ecredpro";
import { CONTRACT_IDENTITY_BUCKET, isContractIdentityArtifactPath } from "@/lib/identity/contract-capture";

// Reserved test domains (RFC 2606/6761): one undeliverable address makes the provider refuse the whole alert.
const TEST_EMAIL = /@(example\.(com|net|org)|[^@]+\.(example|invalid|test|localhost))$/i;
const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" })[char]!);

/**
 * Authenticated cron worker (every 10 minutes). Records the host backup status sent in the body,
 * checks job heartbeats and queues, and e-mails the active operators when something needs a person
 * (same problem set at most every 6 hours).
 */
export async function POST(request: Request) {
  if (!bearerMatches(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const runStartedAt = performance.now();
  const admin = createSupabaseAdminClient();
  if (!admin) return NextResponse.json({ error: "not_configured" }, { status: 503 });
  const recordHeartbeat = async (job: string, write: () => PromiseLike<{ error: { code?: string } | null }>) => {
    const code = await heartbeatWriteError(write);
    if (!code) return true;
    logger.error({ job, code }, "Health heartbeat persistence failed");
    return false;
  };
  const heartbeatUnavailable = () => NextResponse.json({ error: "heartbeat_persistence_failed" }, { status: 503 });

  // Backup status line written by the host script: "ok <iso> size=<bytes> restore=<ok|skipped>" or "error <iso> <code>".
  let status: string;
  try { status = (await readBoundedText(request, 2_048)).trim().slice(0, 200); }
  catch (error) { return NextResponse.json({ error: error instanceof BodyTooLargeError ? "too_large" : "invalid_body" }, { status: error instanceof BodyTooLargeError ? 413 : 400 }); }
  const documentCleanup = await cleanupExpiredStoreSignupDocuments(admin);
  let similarCustomersRefreshed: number | null = null;
  try {
    const { data, error } = await admin.rpc("refresh_customer_similarity_signals", { p_limit: 200 });
    if (!error && typeof data === "number" && Number.isInteger(data) && data >= 0) similarCustomersRefreshed = data;
    else logger.error({ code: error?.code ?? "invalid_count" }, "Customer similarity index refresh failed");
  } catch { logger.error({}, "Customer similarity index refresh unavailable"); }
  const rpc = admin.rpc as unknown as (name: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { code?: string } | null }>;
  let identityCleanup: unknown = null;
  let identityCleanupError: string | null = null;
  try {
    const result = await rpc.call(admin, "cleanup_stale_identity_captures", { p_limit: 200 });
    identityCleanup = result.data;
    identityCleanupError = result.error ? result.error.code || "unknown" : null;
  } catch {
    identityCleanupError = "unknown";
  }
  if (identityCleanupError) logger.error({ code: identityCleanupError }, "Identity capture lease cleanup failed");
  if (!(await recordHeartbeat("identity_capture_cleanup", () => admin.rpc("record_heartbeat", {
    p_job: "identity_capture_cleanup", p_ok: !identityCleanupError,
    p_error: identityCleanupError ? "cleanup_failed" : null, p_details: identityCleanup ?? {},
  })))) return heartbeatUnavailable();
  let contractArtifactsRemoved = 0;
  let contractArtifactsCleanupFailed = false;
  try {
    const { data, error } = await rpc.call(admin, "contract_identity_artifacts_for_cleanup", { p_limit: 200 });
    if (error) contractArtifactsCleanupFailed = true;
    if (Array.isArray(data) && data.length) {
      const paths = data.filter(isContractIdentityArtifactPath);
      contractArtifactsCleanupFailed ||= paths.length !== data.length;
      if (paths.length) {
        const removal = await admin.storage.from(CONTRACT_IDENTITY_BUCKET).remove(paths);
        contractArtifactsCleanupFailed ||= Boolean(removal.error);
        contractArtifactsRemoved = removal.error ? 0 : removal.data.length;
      }
    }
  } catch { contractArtifactsCleanupFailed = true; }
  let whatsappLinksCleanupFailed = false;
  try {
    const { error } = await rpc.call(admin, "purge_expired_evolution_collection_links", { p_limit: 200 });
    whatsappLinksCleanupFailed = Boolean(error);
  } catch { whatsappLinksCleanupFailed = true; }
  const match = /^(ok|error) (\S+)(.*)$/.exec(status);
  if (match) {
    const at = Date.parse(match[2]);
    const fresh = Number.isFinite(at) && Date.now() - at < 26 * 60 * 60 * 1000;
    const ok = match[1] === "ok" && fresh;
    if (!(await recordHeartbeat("backup", () => admin.rpc("record_heartbeat", {
      p_job: "backup", p_ok: ok, p_error: ok ? null : match[1] === "ok" ? "backup_atrasado" : match[3].trim() || "backup_falhou",
      p_details: { backup_at: match[2], info: match[3].trim() },
    })))) return heartbeatUnavailable();
  }

  const asaasEnabled = process.env.ASAAS_ENABLED === "true";
  const visionEnabled = Boolean(process.env.VISION_URL && process.env.VISION_TOKEN);
  if (visionEnabled) {
    const visionStartedAt = performance.now();
    const visionReady = await checkVisionReadiness(process.env.VISION_URL!, process.env.VISION_TOKEN!);
    if (!(await recordHeartbeat("vision", () => admin.rpc("record_heartbeat", {
      p_job: "vision", p_ok: visionReady, p_error: visionReady ? null : "vision_worker_unready",
      p_details: { ready: visionReady, duration_ms: Math.floor(performance.now() - visionStartedAt) },
    })))) return heartbeatUnavailable();
  }
  const bankConfig = getBankConfig();
  const bankConfigError = asaasConfigurationProblem(asaasEnabled, Boolean(bankConfig));
  if (!(await recordHeartbeat("asaas_config", () => admin.rpc("record_heartbeat", {
    p_job: "asaas_config", p_ok: !bankConfigError, p_error: bankConfigError,
    p_details: { enabled: asaasEnabled, configured: Boolean(bankConfig) },
  })))) return heartbeatUnavailable();
  const webhookCutoff = new Date(Date.now() - ASAAS_WEBHOOK_STALE_AFTER_MINUTES * 60_000).toISOString();
  const [{ data: beats, error: beatsError }, { data: checks, error }, { data: appErrors, error: appErrorsError }, providerWebhookProblem, { data: oldestPendingWebhook, error: webhookLogError }] = await Promise.all([
    admin.from("system_heartbeats").select("job, last_run_at, last_ok_at, last_error, details"),
    admin.rpc("system_health"),
    admin.from("system_heartbeat_failures").select("error").eq("job", "app").gte("created_at", new Date(Date.now() - 10 * 60_000).toISOString()).limit(50),
    asaasWebhookProblem(bankConfig),
    admin.from("asaas_webhook_log").select("received_at").is("processed_at", null).lt("received_at", webhookCutoff).order("received_at", { ascending: true }).limit(1).maybeSingle(),
  ]);
  if (beatsError || error || appErrorsError) {
    if (!(await recordHeartbeat("saude", () => admin.rpc("record_heartbeat", { p_job: "saude", p_ok: false, p_error: "health_data_unavailable", p_details: { duration_ms: Math.floor(performance.now() - runStartedAt) } })))) return heartbeatUnavailable();
    return NextResponse.json({ error: "health_failed" }, { status: 500 });
  }
  const localWebhookProblem = webhookLogError ? null : staleAsaasWebhookProblem(oldestPendingWebhook?.received_at ?? null);
  const webhookLogState = webhookLogError ? "unavailable" : localWebhookProblem ? "pending" : "clear";
  const providerState = !bankConfig ? (asaasEnabled ? "configuration_invalid" : "disabled") : providerWebhookProblem ? "attention" : "ok";
  const webhookErrors = [webhookLogError && "local_queue_check_failed", localWebhookProblem, providerWebhookProblem && "provider_check_failed"].filter(Boolean);
  if (!(await recordHeartbeat("asaas_webhook", () => admin.rpc("record_heartbeat", {
    p_job: "asaas_webhook", p_ok: webhookErrors.length === 0, p_error: webhookErrors.join(",") || null,
    p_details: { local_queue: webhookLogState, provider: providerState },
  })))) return heartbeatUnavailable();
  const heartbeats = (beats ?? []) as Heartbeat[];
  // This run records its own result below; do not report the monitor as missing by removing its heartbeat.
  const requiredJobs = requiredHeartbeatJobs({
    monthlyReports: monthlyReportsScheduled(),
    ai: aiReviewConfigured(), asaasEnabled, asaasConfigured: Boolean(bankConfig), bureau: bureauConfigured(),
    storeWebhooks: process.env.STORE_WEBHOOKS_ENABLED === "true", vision: visionEnabled,
  });
  const jobProblems = heartbeatProblems(heartbeats, Date.now(), requiredJobs).filter((problem) => problem.job !== "saude" && problem.job !== "asaas_config" && problem.job !== "asaas_webhook");
  if (bankConfigError && !cronPaused(heartbeats)) jobProblems.push({ job: "asaas_config", label: "Configuração do Asaas", problem: "configuração inválida" });
  if (contractArtifactsCleanupFailed) jobProblems.push({ job: "contract_identity_cleanup", label: "Imagens do aceite", problem: "remoção pendente" });
  if (whatsappLinksCleanupFailed) jobProblems.push({ job: "whatsapp_links_cleanup", label: "Vínculos de resposta do WhatsApp", problem: "remoção pendente" });
  if (documentCleanup.failed) jobProblems.push({ job: "store_signup_document_cleanup", label: "Documentos de cadastro", problem: "remoção pendente" });
  if (similarCustomersRefreshed === null) jobProblems.push({ job: "customer_similarity", label: "Cadastros parecidos", problem: "índice indisponível" });
  if (webhookLogError) jobProblems.push({ job: "asaas_webhook", label: "Webhook do Asaas", problem: "não foi possível consultar a fila local" });
  else if (localWebhookProblem) jobProblems.push({ job: "asaas_webhook", label: "Webhook do Asaas", problem: "há evento local sem processamento há pelo menos 15 minutos" });
  if (providerWebhookProblem) jobProblems.push({ job: "asaas_webhook", label: "Webhook do Asaas", problem: providerWebhookProblem });
  // Server errors of the last 10 minutes (route pattern only). The problem text stays the same, so the alert repeats only every 6 hours.
  if (appErrors?.length) {
    const routes = [...new Set(appErrors.map((row) => String(row.error ?? "").split(" ").slice(0, 2).join(" ")))].slice(0, 5).join(", ");
    jobProblems.push({ job: "app", label: `Erros no servidor (${appErrors.length} em 10 min: ${routes})`, problem: "erros recentes" });
  }
  const queueProblems = ((checks ?? []) as { check_key: string; item_count: number }[])
    .filter((row) => Number(row.item_count) > 0 && HEALTH_CHECKS[row.check_key]?.alert)
    .map((row) => ({ key: row.check_key, count: Number(row.item_count), ...HEALTH_CHECKS[row.check_key] }));
  if (!(await recordHeartbeat("saude", () => admin.rpc("record_heartbeat", { p_job: "saude", p_ok: true, p_details: { duration_ms: Math.floor(performance.now() - runStartedAt), job_problems: jobProblems.length, queue_problems: queueProblems.length, signup_document_cleanup: documentCleanup, contract_identity_images_removed: contractArtifactsRemoved, similar_customers_refreshed: similarCustomersRefreshed } })))) return heartbeatUnavailable();

  const signature = [...jobProblems.map((item) => `${item.job}:${item.problem}`), ...queueProblems.map((item) => item.key)].sort().join("|");
  if (!signature) {
    if (!(await recordHeartbeat("alerta", () => admin.rpc("record_heartbeat", { p_job: "alerta", p_ok: true, p_details: { signature: "" } })))) return heartbeatUnavailable();
    return NextResponse.json({ ok: true, problems: 0 });
  }
  const previous = ((beats ?? []) as Heartbeat[]).find((beat) => beat.job === "alerta");
  if (shouldSuppressHealthAlert(previous, signature)) {
    return NextResponse.json({ ok: true, problems: signature.split("|").length, alerted: false });
  }

  const [email, whatsapp] = await Promise.allSettled([
    emailOperators(admin, jobProblems, queueProblems), whatsappOperators(admin, jobProblems, queueProblems),
  ]);
  const emailStatus = alertDeliveryStatus("email", email);
  const whatsappStatus = alertDeliveryStatus("whatsapp", whatsapp);
  const sent = [emailStatus, whatsappStatus].some((status) => status === "sent" || status === "partial");
  if (!(await recordHeartbeat("alerta", () => admin.rpc("record_heartbeat", {
    p_job: "alerta", p_ok: sent, p_error: sent ? null : "alert_delivery_failed",
    p_details: { signature, sent_at: sent ? new Date().toISOString() : previous?.details?.sent_at ?? null, email: emailStatus, whatsapp: whatsappStatus },
  })))) return heartbeatUnavailable();
  return NextResponse.json({ ok: sent, problems: signature.split("|").length, alerted: sent }, { status: sent ? 200 : 503 });
}

/**
 * The Asaas webhook queue is sequential: one rejected event pauses every later one (settlements stop). Returns the
 * problem, or null when the webhook of this app is enabled and running (or the integration is off).
 */
async function asaasWebhookProblem(config: ReturnType<typeof getBankConfig> = getBankConfig()) {
  if (!config) return null;
  try {
    const list = await asaasRequest(config, "/webhooks?limit=100");
    const hooks = (Array.isArray(list.data) ? list.data : []) as { url?: string; enabled?: boolean; interrupted?: boolean; events?: unknown }[];
    const mine = hooks.filter((hook) => String(hook.url ?? "").endsWith("/api/webhooks/asaas"));
    if (!mine.length) return "não cadastrado no Asaas";
    if (mine.some((hook) => hook.interrupted)) return "fila pausada: as baixas pararam até reativar no Asaas";
    if (mine.some((hook) => hook.enabled === false)) return "desativado no Asaas";
    const missing = missingRequiredWebhookEvents(mine);
    if (missing.length) return `eventos obrigatórios ausentes no Asaas: ${missing.join(", ")}`;
    return null;
  } catch { return "não foi possível consultar o Asaas"; }
}

function alertDeliveryStatus(channel: "email" | "whatsapp", result: PromiseSettledResult<HealthAlertDelivery>): HealthAlertDelivery {
  if (result.status === "fulfilled") return result.value;
  logger.warn({ channel }, "Health alert channel failed");
  return "failed";
}

/** Same alert by WhatsApp to the operator alert phones (Política de crédito → WhatsApp), when connected. */
async function whatsappOperators(
  admin: NonNullable<ReturnType<typeof createSupabaseAdminClient>>,
  jobs: { label: string; problem: string }[],
  queues: { label: string; count: number; action: string }[],
): Promise<HealthAlertDelivery> {
  const configs = await getEvolutionConfigs();
  if (!configs.length) return "unavailable";
  const { data: phonesRaw, error } = await admin.rpc("operator_alert_phones");
  if (error) return "failed";
  const phones = [...new Set(String(phonesRaw ?? "").split(",").map((value) => toWhatsAppNumber(value)).filter((value): value is string => Boolean(value)))];
  if (!phones.length) return "unavailable";
  let connected = false;
  for (const config of configs) try { if (await getConnectionState(config) === "open") { connected = true; break; } } catch { /* Try the contingency sender. */ }
  if (!connected) return "failed";
  const base = process.env.ADMIN_HOST ? `https://${process.env.ADMIN_HOST}` : "";
  const text = ["Alerta CredCompras Boletos", ...jobs.map((item) => `• ${item.label}: ${item.problem}`), ...queues.map((item) => `• ${item.label}: ${item.count}. ${item.action}`), base ? `Abrir: ${base}/operador/saude` : ""].filter(Boolean).join("\n");
  let accepted = 0;
  for (const phone of phones) {
    if (await sendTextWithFallback(phone, text, configs).catch(() => "unknown") === "accepted") accepted++;
    else logger.warn({}, "Health alert WhatsApp failed");
  }
  if (accepted === phones.length) return "sent";
  return accepted ? "partial" : "failed";
}

async function emailOperators(
  admin: NonNullable<ReturnType<typeof createSupabaseAdminClient>>,
  jobs: { label: string; problem: string }[],
  queues: { label: string; count: number; action: string; href: string }[],
): Promise<HealthAlertDelivery> {
  const apiKey = process.env.RESEND_API_KEY, from = process.env.RESEND_FROM_EMAIL;
  if (!apiKey || !from) return "unavailable";
  const { data: operators, error } = await admin.from("user_memberships").select("user_id").eq("role", "operator").eq("active", true);
  if (error) return "failed";
  const accounts = await Promise.all((operators ?? []).map((row) => admin.auth.admin.getUserById(row.user_id)));
  const emails = [...new Set(accounts.map(({ data }) => data?.user?.email).filter((email): email is string => Boolean(email) && !TEST_EMAIL.test(email!)))];
  const lookupFailed = accounts.some((account) => account.error);
  if (!emails.length) return lookupFailed ? "failed" : "unavailable";
  const base = process.env.ADMIN_HOST ? `https://${process.env.ADMIN_HOST}` : "";
  const items = [
    ...jobs.map((item) => `<li><strong>${escapeHtml(item.label)}</strong>: ${escapeHtml(item.problem)}</li>`),
    ...queues.map((item) => `<li><strong>${escapeHtml(item.label)}</strong>: ${item.count}. ${escapeHtml(item.action)} — <a href="${escapeHtml(base + item.href)}">abrir</a></li>`),
  ].join("");
  const html = emailLayout({ title: "Itens precisam de atenção", tone: "warn", paragraphs: ["O sistema CredCompras Boletos encontrou os itens abaixo."], items: [items], button: { label: "Abrir saúde do sistema", url: `${base}/operador/saude` }, note: "Este aviso se repete a cada 6 horas enquanto o problema continuar." });
  try {
    const response = await fetchProvider("resend", "https://api.resend.com/emails", {
      method: "POST",
      signal: AbortSignal.timeout(15_000),
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: emails, subject: "Alerta do sistema CredCompras Boletos", html }),
    });
    if (!response.ok) {
      logger.warn({ status: response.status }, "Health alert e-mail failed");
      return "failed";
    }
    return lookupFailed ? "partial" : "sent";
  } catch {
    logger.warn({}, "Health alert e-mail failed");
    return "failed";
  }
}
