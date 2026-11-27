import { getAccessContext } from "@/lib/auth/access";
import { operatorCan } from "@/lib/operator/permissions";
import { csvMoney, auditedCsvResponse } from "@/lib/csv";
import { addDays, daysSince } from "@/lib/ui/dates";
import { todayInBrazil } from "@/lib/ui/labels";

const DAYS: Record<string, number> = { "30": 30, "90": 90, "365": 365 };

/** CSV of the per-store dashboard for the chosen period (operator session + RLS). */
export async function GET(request: Request) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator" || !operatorCan(context.membership.operator_role, "finance")) {
    return new Response("Acesso negado.", { status: 403 });
  }
  const query = new URL(request.url).searchParams;
  const days = daysSince(query.get("desde"), todayInBrazil()) ?? DAYS[query.get("periodo") ?? "30"] ?? 30;
  const { data, error } = await context.client.rpc("operator_dashboard", { p_since: addDays(todayInBrazil(), -days) });
  if (error) return new Response("Não foi possível gerar o arquivo.", { status: 500 });
  const rows = (data ?? []) as Record<string, string | number | boolean | null>[];
  return auditedCsvResponse(context.client, request, "operador/painel", `painel-${days}-dias.csv`,
    ["Loja", "Ativa", "Propostas", "Aprovadas", "Recusadas", "Canceladas", "Análise média (min)", "Vendas", "Vendido (R$)", "Recebido (R$)", "Recebido menos antecipações (R$)", "Em aberto (R$)", "Vencido (R$)", "Antecipações a enviar (R$)", "Antecipado (R$)"],
    rows.map((row) => [row.store_name, row.store_active ? "sim" : "não", row.applications, row.approved, row.rejected, row.cancelled, row.avg_review_minutes == null ? "" : Math.round(Number(row.avg_review_minutes)), row.sales, csvMoney(row.sold_cents as number), csvMoney(row.received_cents as number), csvMoney(row.credmais_share_cents as number), csvMoney(row.open_cents as number), csvMoney(row.overdue_cents as number), csvMoney(row.payout_pending_cents as number), csvMoney(row.payout_completed_cents as number)]));
}
