import { NextResponse } from "next/server";
import { heartbeatWriteError, monthlyReportsConfigured } from "@/lib/health";
import { emailLayout } from "@/lib/email/layout";
import { sendDeliveryEmail } from "@/lib/messages/delivery";
import { beginOperationalDelivery, finishOperationalDelivery, type DeliveryClaim } from "@/lib/messages/operational";
import { bearerMatches } from "@/lib/security/secret";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { logger } from "@/lib/logger";

type MonthlyDelivery = { month: string; store_id: string | null; store_name: string | null; emails: string[] };
type MonthlySummary = { submitted: number; approved: number; sales: number; sales_cents: number; payouts_cents: number; forms: number };
const monthLabel = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" });
const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const batchSize = 8;

/** Delivers a bounded batch independently of payment reminders, boletos and payouts. */
export async function POST(request: Request) {
  if (!bearerMatches(request.headers.get("authorization"), process.env.CRON_SECRET)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const admin = createSupabaseAdminClient();
  if (!admin) return NextResponse.json({ error: "not_configured" }, { status: 503 });
  if (!monthlyReportsConfigured()) return NextResponse.json({ skipped: "email_not_configured" });
  const startedAt = Date.now();
  const totals = { claimed: 0, sent: 0, skipped: 0, failed: 0, unconfirmed: 0 };
  const record = async (reason: string | null) => {
    const persistenceError = await heartbeatWriteError(() => admin.rpc("record_heartbeat", {
      p_job: "resumos", p_ok: reason === null, ...(reason ? { p_error: reason } : {}),
      p_details: { ...totals, duration_ms: Date.now() - startedAt },
    }));
    const result = { claimed: totals.claimed, sent: totals.sent, skipped: totals.skipped, failed: totals.failed };
    if (persistenceError) {
      logger.error({ code: persistenceError }, "Monthly report heartbeat unavailable");
      return NextResponse.json({ ...result, error: "heartbeat_failed" }, { status: 503 });
    }
    if (reason === "claim_failed") return NextResponse.json({ error: reason }, { status: 503 });
    return NextResponse.json({ ...result, ...(reason && reason !== "delivery_failed" ? { error: reason } : {}) }, { status: reason ? 503 : 200 });
  };
  const finish = async (claim: DeliveryClaim<MonthlyDelivery>, channels: Parameters<typeof finishOperationalDelivery>[2]) => {
    if (!await finishOperationalDelivery(admin, claim, channels).catch(() => false)) totals.unconfirmed++;
  };

  try {
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
    const [year, month, day] = today.split("-").map(Number);
    const enqueueMonth = day <= 3 ? new Date(Date.UTC(year, month - 2, 1)).toISOString().slice(0, 10) : null;
    const { data, error } = await admin.rpc("claim_monthly_report_batch", { p_enqueue_month: enqueueMonth, p_limit: batchSize });
    if (error) {
      logger.error({ code: error.code }, "Monthly report batch unavailable");
      return record("claim_failed");
    }
    const claims = (data ?? []) as DeliveryClaim<MonthlyDelivery>[];
    totals.claimed = claims.length;
    for (const claim of claims) {
      const report = claim.payload;
      if (!report.emails.length) {
        await finish(claim, { whatsapp: "skipped", email: "skipped" });
        totals.skipped++;
        continue;
      }
      const { data: summary, error: summaryError } = await admin.rpc("store_month_summary", { p_store_id: report.store_id, p_month: report.month });
      if (!summary || summaryError) {
        logger.warn({ code: summaryError?.code }, "Monthly report summary unavailable");
        await finish(claim, { whatsapp: "skipped", email: "failed" });
        totals.failed++;
        continue;
      }
      const row = summary as MonthlySummary;
      const label = monthLabel.format(new Date(`${report.month}T12:00:00Z`));
      const store = Boolean(report.store_id);
      const host = store ? process.env.STORE_HOST : process.env.ADMIN_HOST;
      const html = emailLayout({
        title: store ? `Resumo de ${label}` : `Operação em ${label}`,
        paragraphs: [store ? `Veja como foi o crediário da ${report.store_name} no mês.` : "Resumo de todas as lojas no mês. O fechamento completo está no painel."],
        rows: [["Fichas online", String(row.forms)], ["Solicitações", String(row.submitted)], ["Aprovadas", String(row.approved)], ["Vendas", `${row.sales} · ${money.format(row.sales_cents / 100)}`], ["Repasses gerados", money.format(row.payouts_cents / 100)]],
        ...(host ? { button: { label: store ? "Abrir o painel da loja" : "Abrir o fechamento", url: `https://${host}${store ? "/loja/relatorios" : `/operador/fechamento?mes=${report.month.slice(0, 7)}`}` } } : {}),
      });
      if (!await beginOperationalDelivery(admin, claim)) { totals.failed++; continue; }
      const email = await sendDeliveryEmail({ to: report.emails, subject: `CredMaisPay: ${store ? "resumo" : "fechamento"} de ${label}`, html, idempotencyKey: `credmaispay-delivery-${claim.delivery_id}` });
      if (email === "accepted") totals.sent++;
      else totals.failed++;
      await finish(claim, { whatsapp: "skipped", email });
    }

    return record(totals.unconfirmed ? "delivery_state_unconfirmed" : totals.failed ? "delivery_failed" : null);
  } catch {
    logger.error({}, "Monthly report processing interrupted");
    return record("processing_failed");
  }
}
