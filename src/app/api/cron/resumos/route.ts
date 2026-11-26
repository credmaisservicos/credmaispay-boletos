import { NextResponse } from "next/server";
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
  if (!process.env.RESEND_API_KEY || !process.env.RESEND_FROM_EMAIL) return NextResponse.json({ skipped: "email_not_configured" });
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
  const [year, month, day] = today.split("-").map(Number);
  const enqueueMonth = day <= 3 ? new Date(Date.UTC(year, month - 2, 1)).toISOString().slice(0, 10) : null;
  const { data, error } = await admin.rpc("claim_monthly_report_batch", { p_enqueue_month: enqueueMonth, p_limit: batchSize });
  if (error) {
    logger.error({ code: error.code }, "Monthly report batch unavailable");
    return NextResponse.json({ error: "claim_failed" }, { status: 503 });
  }
  const claims = (data ?? []) as DeliveryClaim<MonthlyDelivery>[];
  let sent = 0, skipped = 0, failed = 0;
  for (const claim of claims) {
    const report = claim.payload;
    if (!report.emails.length) {
      await finishOperationalDelivery(admin, claim, { whatsapp: "skipped", email: "skipped" });
      skipped++;
      continue;
    }
    const { data: summary, error: summaryError } = await admin.rpc("store_month_summary", { p_store_id: report.store_id, p_month: report.month });
    if (!summary || summaryError) {
      logger.warn({ code: summaryError?.code }, "Monthly report summary unavailable");
      await finishOperationalDelivery(admin, claim, { whatsapp: "skipped", email: "failed" });
      failed++;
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
    if (!await beginOperationalDelivery(admin, claim)) { failed++; continue; }
    const email = await sendDeliveryEmail({ to: report.emails, subject: `CredMaisPay: ${store ? "resumo" : "fechamento"} de ${label}`, html, idempotencyKey: `credmaispay-delivery-${claim.delivery_id}` });
    await finishOperationalDelivery(admin, claim, { whatsapp: "skipped", email });
    if (email === "accepted") sent++;
    else failed++;
  }
  return NextResponse.json({ claimed: claims.length, sent, skipped, failed }, { status: failed ? 503 : 200 });
}
