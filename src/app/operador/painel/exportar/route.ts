import { getAccessContext } from "@/lib/auth/access";
import { operatorCan } from "@/lib/operator/permissions";
import { csvMoney, auditedCsvResponse } from "@/lib/csv";
import { addDays } from "@/lib/ui/dates";
import { todayInBrazil } from "@/lib/ui/labels";
import { dashboardPeriod, dashboardStores } from "../dashboard-filters";

/** CSV of the per-store dashboard for the chosen period (operator session + RLS). */
export async function GET(request: Request) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator" || !operatorCan(context.membership.operator_role, "finance")) {
    return new Response("Acesso negado.", { status: 403 });
  }
  const query = new URL(request.url).searchParams;
  const today = todayInBrazil();
  const { days } = dashboardPeriod(query.get("periodo"), query.get("desde"), today);
  const offset = days - 1;
  const { data, error } = await context.client.rpc("operator_dashboard", { p_since: addDays(today, -offset) });
  if (error) return new Response("Não foi possível gerar o arquivo.", { status: 500 });
  const { filtered } = dashboardStores(data, {
    q: query.get("q") ?? "",
    ordem: query.get("ordem") ?? "",
    direcao: query.get("direcao") ?? "",
  });
  return auditedCsvResponse(context.client, request, "operador/painel", `painel-${offset + 1}-dias.csv`,
    ["Loja", "Ativa", "Propostas", "Aprovadas", "Recusadas", "Canceladas", "Análise média (min)", "Vendas", "Vendido (R$)", "Recebido (R$)", "Saldo após repasses (R$)", "Em aberto (R$)", "Vencido (R$)", "Repasses pendentes (R$)", "Repasses concluídos no período (R$)"],
    filtered.map((row) => [row.store_name, row.store_active ? "sim" : "não", row.applications, row.approved, row.rejected, row.cancelled, row.avg_review_minutes == null ? "" : Math.round(Number(row.avg_review_minutes)), row.sales, csvMoney(row.sold_cents), csvMoney(row.received_cents), csvMoney(row.credmais_share_cents), csvMoney(row.open_cents), csvMoney(row.overdue_cents), csvMoney(row.payout_pending_cents), csvMoney(row.payout_completed_cents)]));
}
