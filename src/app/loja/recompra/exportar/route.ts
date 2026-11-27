import { getAccessContext } from "@/lib/auth/access";
import { auditedCsvResponse, csvDateTime, csvMoney } from "@/lib/csv";
import { storeCan } from "@/lib/store/permissions";
import { repurchaseFilters, repurchaseRows, type RepurchaseCandidate } from "@/lib/store/repurchase";

const failure = (body: string, status: number) => new Response(body, { status, headers: { "Cache-Control": "no-store" } });

export async function GET(request: Request) {
  const context = await getAccessContext();
  const member = context?.membership;
  if (!context || context.unit.needsChoice || !member?.active || !member.store_id || !["store_admin", "store_staff"].includes(member.role)
    || !storeCan(member, "clientes_ler") || !storeCan(member, "clientes_exportar")) return failure("Acesso negado.", 403);
  const billing = await context.client.rpc("store_billing_block", { p_store_id: member.store_id });
  if (billing.error || typeof billing.data !== "boolean") return failure("Não foi possível confirmar o acesso. Tente novamente.", 503);
  if (billing.data) return failure("Regularize a mensalidade para exportar.", 403);

  const { data, error } = await context.client.rpc("store_repurchase_list");
  if (error?.code === "42501") return failure("Acesso negado.", 403);
  if (error || !Array.isArray(data)) return failure("Não foi possível consultar a lista de recompra.", 503);
  const filters = repurchaseFilters(Object.fromEntries(new URL(request.url).searchParams));
  const rows = repurchaseRows(data as RepurchaseCandidate[], filters);
  return auditedCsvResponse(context.client, request, "loja/recompra", "recompra.csv",
    ["Cliente", "Compras", "Parcelas pagas", "Total de parcelas", "Saldo em aberto (R$)", "Última compra", "Contato registrado"],
    rows.map(row => [row.full_name, row.purchases, row.paid, row.total, csvMoney(row.open_cents), csvDateTime(row.last_sale_at), csvDateTime(row.contacted_at)]));
}
