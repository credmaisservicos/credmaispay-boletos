import { getAccessContext } from "@/lib/auth/access";
import { auditedCsvResponse, csvMoney } from "@/lib/csv";
import { parseUnitId } from "@/lib/store/active-unit.mjs";
import { filterPerformanceRows, performanceName, performanceRange, readPerformanceFilters, type PerformancePerson, type PerformanceRow } from "@/lib/store/performance-filters";
import { todayInBrazil } from "@/lib/ui/labels";

export async function GET(request: Request) {
  const context = await getAccessContext(["store_admin"]);
  const member = context?.membership;
  const url = new URL(request.url);
  const requestedUnit = parseUnitId(url.searchParams.get("unidade"));
  if (!context || !member?.active || member.role !== "store_admin" || !member.store_id
    || requestedUnit !== member.store_id || url.searchParams.getAll("unidade").length !== 1 || context.unit.needsChoice) {
    return new Response("Acesso negado.", { status: 403 });
  }
  if (["periodo", "q", "ordem"].some((key) => url.searchParams.getAll(key).length > 1)) return new Response("Confira os filtros da exportação.", { status: 400 });
  const { data: blocked, error: billingError } = await context.client.rpc("store_billing_block", { p_store_id: member.store_id });
  if (billingError || typeof blocked !== "boolean") return new Response("Não foi possível confirmar o acesso da unidade.", { status: 503 });
  if (blocked) return new Response("Regularize a mensalidade para exportar.", { status: 403 });

  const filters = readPerformanceFilters(Object.fromEntries(url.searchParams));
  const [from, to] = performanceRange(filters.period, todayInBrazil());
  const [{ data, error, count }, { data: team, error: teamError }] = await Promise.all([
    context.client.rpc("store_team_performance", { p_from: from, p_to: to }, { count: "exact" }),
    context.client.rpc("store_reporting_team", { p_report: "performance" }),
  ]);
  if (error || teamError || !data || !team || count == null) return new Response("Não foi possível consultar o desempenho.", { status: 503 });
  if (data.length !== count || count > 5000) return new Response("A consulta excedeu o limite do arquivo. Nenhum arquivo parcial foi gerado.", { status: 413 });
  const emails = new Map((team as PerformancePerson[]).flatMap((entry) => entry.email ? [[entry.user_id, entry.email] as const] : []));
  const rows = filterPerformanceRows(data as PerformanceRow[], emails, filters);
  url.searchParams.set("de", from);
  url.searchParams.set("ate", to);
  return auditedCsvResponse(context.client, new Request(url), "loja/desempenho", `desempenho-${from}-${to}.csv`,
    ["Pessoa", "Solicitações enviadas", "Aprovadas", "Recusadas", "Vendas", "Valor vendido (R$)"],
    rows.map((row) => [performanceName(row.email), row.applications, row.approved, row.rejected, row.sales, csvMoney(row.sales_cents)]));
}
