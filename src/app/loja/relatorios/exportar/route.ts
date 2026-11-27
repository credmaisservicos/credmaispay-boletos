import { getAccessContext } from "@/lib/auth/access";
import { auditedCsvResponse, csvMoney } from "@/lib/csv";
import { storeCan } from "@/lib/store/permissions";
import { loadSalesReport, readSalesReportPeriod, REPORT_CHANNEL_LABELS, REPORT_GROUP_LABELS, salesReportGroupLabel, salesResultLines } from "@/lib/store/sales-report";
import { todayInBrazil } from "@/lib/ui/labels";

export async function GET(request: Request) {
  const context = await getAccessContext();
  const member = context?.membership;
  if (!context || !member?.active || !member.store_id || !["store_admin", "store_staff"].includes(member.role)
    || !storeCan(member, "financeiro_ler") || !storeCan(member, "financeiro_exportar")) return new Response("Acesso negado.", { status: 403 });
  const params = new URL(request.url).searchParams;
  if (["de", "ate", "desde", "dias"].some(key => params.getAll(key).length > 1)) return new Response("Confira o período informado.", { status: 400 });
  const dates = readSalesReportPeriod(Object.fromEntries(params), todayInBrazil());
  const { data, error } = await loadSalesReport(context.client, dates, true);
  if (error?.code === "22023") return new Response("Confira o período informado.", { status: 400 });
  if (error?.code === "42501") return new Response("Acesso negado.", { status: 403 });
  if (!data) return new Response("Não foi possível confirmar o relatório.", { status: 503 });
  const summary = data.periods.flatMap(period => {
    const bounds = period.offset === 0 ? [dates.from, dates.to] : [dates.previousFrom, dates.previousTo];
    const line = (label: string, quantity: number | null, cents?: number) => ["Indicador", ...bounds, "Crediário", label, quantity, cents === undefined ? "" : csvMoney(cents)];
    return [line("Vendas", period.sales, period.sales_cents), line("Solicitações enviadas", period.submitted), line("Aprovadas", period.approved),
      line("Recusadas", period.rejected), line("Tempo médio de análise (min)", period.avg_minutes)];
  });
  const groups = data.groups.map(row => [REPORT_GROUP_LABELS[row.dimension], dates.from, dates.to, REPORT_CHANNEL_LABELS[row.channel],
    salesReportGroupLabel(row), row.quantity, csvMoney(row.amount_cents)]);
  const result = data.financial_result ? salesResultLines(data.financial_result).map(row => ["Resultado financeiro", dates.from, dates.to,
    "", row.label, "", row.cents === null ? "" : csvMoney(row.cents)]) : [];
  return auditedCsvResponse(context.client, request, "loja/relatorios", `relatorio-loja-${dates.from}-${dates.to}.csv`,
    ["Visão", "Data inicial", "Data final", "Canal", "Item", "Quantidade", "Valor (R$)"], [...summary, ...result, ...groups]);
}
