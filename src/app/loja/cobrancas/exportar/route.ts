import { getAccessContext } from "@/lib/auth/access";
import { auditedCsvResponse, csvDay, csvMoney } from "@/lib/csv";
import { loadStoreOverdue, readStoreOverdueFilters } from "@/lib/queries/store-overdue";
import { storeCan } from "@/lib/store/permissions";
import { todayInBrazil } from "@/lib/ui/labels";

export async function GET(request: Request) {
  const context = await getAccessContext();
  const membership = context?.membership;
  if (!context || !membership?.active || !membership.store_id || !["store_admin", "store_staff"].includes(membership.role)
    || !storeCan(membership, "financeiro_ler") || !storeCan(membership, "financeiro_exportar")) {
    return new Response("Acesso negado.", { status: 403 });
  }
  const params = new URL(request.url).searchParams;
  if (["q", "ref", "dias", "valor"].some(key => params.getAll(key).length > 1)) {
    return new Response("Confira os filtros antes de exportar.", { status: 400 });
  }
  const filters = readStoreOverdueFilters(Object.fromEntries(params));
  if (!filters.valid) return new Response("Confira os filtros antes de exportar.", { status: 400 });
  const { data: blocked, error: blockedError } = await context.client.rpc("store_billing_block", { p_store_id: membership.store_id });
  if (blockedError || typeof blocked !== "boolean") return new Response("Não foi possível confirmar o acesso da loja.", { status: 503 });
  if (blocked) return new Response("Loja bloqueada. Regularize a mensalidade para exportar.", { status: 403 });

  const result = await loadStoreOverdue(context.client, filters, 1, true);
  if (!result.data) {
    if (result.error.code === "54000") return new Response("O filtro excede 10.000 clientes. Refine a busca para exportar.", { status: 413 });
    return new Response("Não foi possível consultar os clientes em atraso.", { status: result.error.code === "42501" ? 403 : 503 });
  }
  return auditedCsvResponse(context.client, request, "loja/cobrancas", `clientes-em-atraso-${todayInBrazil()}.csv`,
    ["Cliente", "Vencimento mais antigo", "Maior atraso (dias)", "Parcelas em atraso", "Valor em atraso (R$)"],
    result.data.rows.map(row => [row.full_name, csvDay(row.oldest_due_on), row.overdue_days, row.overdue_count, csvMoney(row.overdue_cents)]));
}
