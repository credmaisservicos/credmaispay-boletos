import { getAccessContext } from "@/lib/auth/access";
import { csvDateTime, csvMoney, csvResponse } from "@/lib/csv";
import { operatorPayoutConditions, payoutSearchSaleIds, readOperatorPayoutFilters } from "@/lib/operator/payouts";
import { selectAllPages, selectByIds } from "@/lib/queries/batch";
import { loadSaleContexts } from "@/lib/queries/billing";
import { PAYOUT_STATUS } from "@/lib/ui/labels";

type Row = { id: string; store_id: string; sale_id: string; source: string; amount_cents: number; status: string; attempts: number; last_error_code: string | null; provider_transfer_id: string | null; created_at: string; completed_at: string | null };

/** Payouts with the same filters as the page, as CSV (operator session + RLS; paged past the 1000-row limit). */
export async function GET(request: Request) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator") return new Response("Acesso negado.", { status: 403 });
  const url = new URL(request.url).searchParams;
  const filters = readOperatorPayoutFilters({ filtro: url.get("filtro") ?? undefined, loja: url.get("loja") ?? undefined, de: url.get("de") ?? undefined, ate: url.get("ate") ?? undefined, q: url.get("q") ?? undefined });
  const saleIds = await payoutSearchSaleIds(context.client, filters.q);
  const conditions = operatorPayoutConditions(filters, saleIds);
  const { data, error } = await selectAllPages<Row>((start, end) => {
    let query = context.client.from("store_payouts").select("id, store_id, sale_id, source, amount_cents, status, attempts, last_error_code, provider_transfer_id, created_at, completed_at");
    for (const [column, value] of conditions.eq) query = query.eq(column, value);
    if (conditions.from) query = query.gte("created_at", conditions.from);
    if (conditions.to) query = query.lte("created_at", conditions.to);
    if (conditions.saleIds) query = query.in("sale_id", conditions.saleIds);
    return query.order("created_at", { ascending: false }).order("id").range(start, end);
  });
  if (error) return new Response("Não foi possível gerar o arquivo.", { status: 500 });
  const [sales, { data: stores }] = await Promise.all([
    loadSaleContexts(context.client, data.map((row) => row.sale_id)),
    selectByIds<{ id: string; name: string }>(context.client, "stores", "id, name", data.map((row) => row.store_id)),
  ]);
  const storeName = new Map(stores.map((row) => [row.id, row.name]));
  return csvResponse("repasses.csv", ["Gerado em", "Loja", "Cliente", "Protocolo", "Origem", "Valor (R$)", "Situação", "Tentativas", "Erro", "Transferência no banco", "Concluído em"],
    data.map((row) => {
      const sale = sales.get(row.sale_id);
      return [csvDateTime(row.created_at), storeName.get(row.store_id) ?? "", sale?.customerName ?? "", sale?.protocol ?? "", row.source === "entry" ? "Entrada" : row.source === "agreement" ? "Acordo" : "Parcela",
        csvMoney(row.amount_cents), PAYOUT_STATUS[row.status]?.label ?? row.status, row.attempts, row.last_error_code ?? "", row.provider_transfer_id ?? "", csvDateTime(row.completed_at)];
    }));
}
