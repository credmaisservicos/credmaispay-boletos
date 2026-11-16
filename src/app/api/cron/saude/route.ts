import { NextResponse } from "next/server";
import { getBankConfig } from "@/lib/bank/asaas";
import { asaasRequest, REQUIRED_WEBHOOK_EVENTS } from "@/lib/bank/asaas-api";
import { getConnectionState, getEvolutionConfigs, sendTextWithFallback, toWhatsAppNumber } from "@/lib/whatsapp/evolution";
import { BANK_JOBS, HEALTH_CHECKS, heartbeatProblems, type Heartbeat } from "@/lib/health";
import { logger } from "@/lib/logger";
import { bearerMatches } from "@/lib/security/secret";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { emailLayout } from "@/lib/email/layout";
import { BodyTooLargeError, readBoundedText } from "@/lib/http/bounded-body";
import { cleanupExpiredStoreSignupDocuments } from "@/lib/store/signup-document-cleanup";

// Reserved test domains (RFC 2606/6761): one undeliverable address makes the provider refuse the whole alert.
const TEST_EMAIL = /@(example\.(com|net|org)|[^@]+\.(example|invalid|test|localhost))$/i;
const ALERT_INTERVAL_MS = 6 * 60 * 60 * 1000;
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
  const admin = createSupabaseAdminClient();
  if (!admin) return NextResponse.json({ error: "not_configured" }, { status: 503 });

  // Backup status line written by the host script: "ok <iso> size=<bytes> restore=<ok|skipped>" or "error <iso> <code>".
  let status: string;
  try { status = (await readBoundedText(request, 2_048)).trim().slice(0, 200); }
  catch (error) { return NextResponse.json({ error: error instanceof BodyTooLargeError ? "too_large" : "invalid_body" }, { status: error instanceof BodyTooLargeError ? 413 : 400 }); }
  const documentCleanup = await cleanupExpiredStoreSignupDocuments(admin);
  const match = /^(ok|error) (\S+)(.*)$/.exec(status);
  if (match) {
    const at = Date.parse(match[2]);
    const fresh = Number.isFinite(at) && Date.now() - at < 26 * 60 * 60 * 1000;
    const ok = match[1] === "ok" && fresh;
    await admin.rpc("record_heartbeat", {
      p_job: "backup", p_ok: ok, p_error: ok ? null : match[1] === "ok" ? "backup_atrasado" : match[3].trim() || "backup_falhou",
      p_details: { backup_at: match[2], info: match[3].trim() },
    });
  }

  const [{ data: beats }, { data: checks, error }, { data: appErrors }, webhookProblem] = await Promise.all([
    admin.from("system_heartbeats").select("job, last_run_at, last_ok_at, last_error, details"),
    admin.rpc("system_health"),
    admin.from("system_heartbeat_failures").select("error").eq("job", "app").gte("created_at", new Date(Date.now() - 10 * 60_000).toISOString()).limit(50),
    asaasWebhookProblem(),
  ]);
  if (error) {
    await admin.rpc("record_heartbeat", { p_job: "saude", p_ok: false, p_error: "system_health_failed" });
    return NextResponse.json({ error: "health_failed" }, { status: 500 });
  }
  // Bank jobs only run with the bank key; without it their heartbeat is not expected.
  const heartbeats = ((beats ?? []) as Heartbeat[]).filter((beat) => !BANK_JOBS.has(beat.job) || getBankConfig());
  // This run records its own result below; do not report the monitor as missing by removing its heartbeat.
  const jobProblems = heartbeatProblems(heartbeats).filter((problem) => problem.job !== "saude");
  // Server errors of the last 10 minutes (route pattern only). The problem text stays the same, so the alert repeats only every 6 hours.
  if (appErrors?.length) {
    const routes = [...new Set(appErrors.map((row) => String(row.error ?? "").split(" ").slice(0, 2).join(" ")))].slice(0, 5).join(", ");
    jobProblems.push({ job: "app", label: `Erros no servidor (${appErrors.length} em 10 min: ${routes})`, problem: "erros recentes" });
  }
  if (webhookProblem) jobProblems.push({ job: "asaas_webhook", label: "Webhook do Asaas", problem: webhookProblem });
  const queueProblems = ((checks ?? []) as { check_key: string; item_count: number }[])
    .filter((row) => Number(row.item_count) > 0 && HEALTH_CHECKS[row.check_key]?.alert)
    .map((row) => ({ key: row.check_key, count: Number(row.item_count), ...HEALTH_CHECKS[row.check_key] }));
  await admin.rpc("record_heartbeat", { p_job: "saude", p_ok: true, p_details: { job_problems: jobProblems.length, queue_problems: queueProblems.length, signup_document_cleanup: documentCleanup } });

  const signature = [...jobProblems.map((item) => `${item.job}:${item.problem}`), ...queueProblems.map((item) => item.key)].sort().join("|");
  if (!signature) {
    await admin.rpc("record_heartbeat", { p_job: "alerta", p_ok: true, p_details: { signature: "" } });
    return NextResponse.json({ ok: true, problems: 0 });
  }
  const previous = ((beats ?? []) as Heartbeat[]).find((beat) => beat.job === "alerta");
  const lastSignature = String(previous?.details?.signature ?? "");
  const lastSent = Date.parse(String(previous?.details?.sent_at ?? ""));
  if (signature === lastSignature && Number.isFinite(lastSent) && Date.now() - lastSent < ALERT_INTERVAL_MS) {
    return NextResponse.json({ ok: true, problems: signature.split("|").length, alerted: false });
  }

  const [emailed, whatsapped] = await Promise.all([emailOperators(admin, jobProblems, queueProblems), whatsappOperators(admin, jobProblems, queueProblems)]);
  const sent = emailed || whatsapped;
  await admin.rpc("record_heartbeat", { p_job: "alerta", p_ok: sent, p_error: sent ? null : "alert_email_failed", p_details: { signature, sent_at: sent ? new Date().toISOString() : previous?.details?.sent_at ?? null } });
  return NextResponse.json({ ok: true, problems: signature.split("|").length, alerted: sent });
}

/**
 * The Asaas webhook queue is sequential: one rejected event pauses every later one (settlements stop). Returns the
 * problem, or null when the webhook of this app is enabled and running (or the integration is off).
 */
async function asaasWebhookProblem() {
  const config = getBankConfig();
  if (!config) return null;
  try {
    const list = await asaasRequest(config, "/webhooks?limit=100");
    const hooks = (Array.isArray(list.data) ? list.data : []) as { url?: string; enabled?: boolean; interrupted?: boolean; events?: unknown }[];
    const mine = hooks.filter((hook) => String(hook.url ?? "").endsWith("/api/webhooks/asaas"));
    if (!mine.length) return "não cadastrado no Asaas";
    if (mine.some((hook) => hook.interrupted)) return "fila pausada: as baixas pararam até reativar no Asaas";
    if (mine.some((hook) => hook.enabled === false)) return "desativado no Asaas";
    // An absent events list (older API shape) is not a finding; a list missing a required event is.
    const configured = new Set(mine.flatMap((hook) => (Array.isArray(hook.events) ? hook.events : [])));
    const missing = configured.size ? REQUIRED_WEBHOOK_EVENTS.filter((event) => !configured.has(event)) : [];
    if (missing.length) return `eventos obrigatórios ausentes no Asaas: ${missing.join(", ")}`;
    return null;
  } catch { return "não foi possível consultar o Asaas"; }
}

/** Same alert by WhatsApp to the operator alert phones (Política de crédito → WhatsApp), when connected. */
async function whatsappOperators(
  admin: NonNullable<ReturnType<typeof createSupabaseAdminClient>>,
  jobs: { label: string; problem: string }[],
  queues: { label: string; count: number; action: string }[],
) {
  const configs = await getEvolutionConfigs();
  if (!configs.length) return false;
  let connected = false;
  for (const config of configs) try { if (await getConnectionState(config) === "open") { connected = true; break; } } catch { /* Try the contingency sender. */ }
  if (!connected) return false;
  const { data: phonesRaw } = await admin.rpc("operator_alert_phones");
  const phones = String(phonesRaw ?? "").split(",").map((value) => toWhatsAppNumber(value)).filter((value): value is string => Boolean(value));
  if (!phones.length) return false;
  const base = process.env.ADMIN_HOST ? `https://${process.env.ADMIN_HOST}` : "";
  const text = ["Alerta CredMaisPay Boletos", ...jobs.map((item) => `• ${item.label}: ${item.problem}`), ...queues.map((item) => `• ${item.label}: ${item.count}. ${item.action}`), base ? `Abrir: ${base}/operador/saude` : ""].filter(Boolean).join("\n");
  let ok = false;
  for (const phone of phones) { if (await sendTextWithFallback(phone, text, configs) === "accepted") ok = true; else logger.warn({}, "Health alert WhatsApp failed"); }
  return ok;
}

async function emailOperators(
  admin: NonNullable<ReturnType<typeof createSupabaseAdminClient>>,
  jobs: { label: string; problem: string }[],
  queues: { label: string; count: number; action: string; href: string }[],
) {
  const apiKey = process.env.RESEND_API_KEY, from = process.env.RESEND_FROM_EMAIL;
  if (!apiKey || !from) return false;
  const { data: operators } = await admin.from("user_memberships").select("user_id").eq("role", "operator").eq("active", true);
  const emails = (await Promise.all((operators ?? []).map(async (row) => (await admin.auth.admin.getUserById(row.user_id)).data.user?.email)))
    .filter((email): email is string => Boolean(email) && !TEST_EMAIL.test(email!));
  if (!emails.length) return false;
  const base = process.env.ADMIN_HOST ? `https://${process.env.ADMIN_HOST}` : "";
  const items = [
    ...jobs.map((item) => `<li><strong>${escapeHtml(item.label)}</strong>: ${escapeHtml(item.problem)}</li>`),
    ...queues.map((item) => `<li><strong>${escapeHtml(item.label)}</strong>: ${item.count}. ${escapeHtml(item.action)} — <a href="${escapeHtml(base + item.href)}">abrir</a></li>`),
  ].join("");
  const html = emailLayout({ title: "Itens precisam de atenção", tone: "warn", paragraphs: ["O sistema CredMaisPay Boletos encontrou os itens abaixo."], items: [items], button: { label: "Abrir saúde do sistema", url: `${base}/operador/saude` }, note: "Este aviso se repete a cada 6 horas enquanto o problema continuar." });
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      signal: AbortSignal.timeout(15_000),
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: emails, subject: "Alerta do sistema CredMaisPay Boletos", html }),
    });
    if (!response.ok) logger.warn({ status: response.status }, "Health alert e-mail failed");
    return response.ok;
  } catch {
    logger.warn({}, "Health alert e-mail failed");
    return false;
  }
}
