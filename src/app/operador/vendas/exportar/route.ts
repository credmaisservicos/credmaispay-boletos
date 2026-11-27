import { getAccessContext } from "@/lib/auth/access";
import { operatorCan } from "@/lib/operator/permissions";
import { csvDateTime, csvMoney, auditedCsvResponse } from "@/lib/csv";
import { loadSalesExport, type SaleFilters } from "@/lib/queries/sales";
import { todayInBrazil } from "@/lib/ui/labels";

/** CSV of the sales list with the same filters (operator session + RLS). */
export async function GET(request: Request) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator" || !operatorCan(context.membership.operator_role, "finance")) {
    return new Response("Acesso negado.", { status: 403 });
  }
  const params = new URL(request.url).searchParams;
  if (["loja", "filtro", "de", "ate", "q", "ref"].some(key => params.getAll(key).length > 1)) {
    return new Response("Filtros duplicados.", { status: 400 });
  }
  const filters = Object.fromEntries(params) as SaleFilters;
  const { rows, error } = await loadSalesExport(context.client, filters, todayInBrazil());
  if (error) return new Response("Não foi possível gerar o arquivo.", { status: 500 });
  return auditedCsvResponse(context.client, request, "operador/vendas", "vendas.csv",
    ["Data", "Cliente", "Protocolo", "Loja", "Venda (R$)", "Entrada (R$)", "Parcelas", "Pagas", "Vencidas", "Em aberto (R$)", "Total das parcelas (R$)", "Situação"],
    rows.map((row) => [csvDateTime(row.created_at), row.customerName, row.protocol, row.storeName, csvMoney(row.sale_amount_cents), csvMoney(row.entry_cents), row.installment_count, row.paidCount, row.overdueCount, csvMoney(row.openCents), csvMoney(row.total_installments_cents), row.status === "cancelled" ? "Cancelada" : "Ativa"]));
}
