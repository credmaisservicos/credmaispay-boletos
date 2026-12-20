import { getAccessContext } from "@/lib/auth/access";
import { auditedCsvResponse, csvDay, csvMoney } from "@/lib/csv";
import { operatorCan } from "@/lib/operator/permissions";
import { receivablePeriod, receivableView } from "@/lib/operator/receivables";
import { loadSaleContexts } from "@/lib/queries/billing";
import { loadOperatorStoreOptions } from "@/lib/queries/operator-stores";
import { parseUnitId } from "@/lib/store/active-unit.mjs";
import { todayInBrazil } from "@/lib/ui/labels";

type Installment = { id: string; store_id: string; sale_id: string; installment_number: number; due_on: string; amount_cents: number; status: string };
const MAX_PAGES = 200; // 50 per page: up to 10,000 installments per file.

/** The current Recebimentos view (upcoming, overdue or paid) as CSV, with the same store filter. */
export async function GET(request: Request) {
  const context = await getAccessContext();
  // Customers of every store: finance and admin only, like the overdue export.
  if (!context?.membership?.active || context.membership.role !== "operator" || !operatorCan(context.membership.operator_role, "finance")) return new Response("Acesso negado.", { status: 403 });
  const params = new URL(request.url).searchParams;
  const view = receivableView(params.get("ver") ?? undefined);
  const store = parseUnitId(params.get("loja") ?? undefined) ?? null;
  const period = receivablePeriod(params.get("de"), params.get("ate"));
  const search = (params.get("q") ?? "").trim().slice(0, 100);
  const today = todayInBrazil();
  const { client } = context;
  const rows: Installment[] = [];
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const { data, error } = await client.rpc("operator_billing_installment_page", { p_today: today, p_store_id: store, p_day: null, p_filter: view.filter, p_query: search, p_page: page, p_from: period.from || null, p_to: period.to || null });
    if (error) return new Response("Não foi possível gerar o arquivo.", { status: 500 });
    const batch = (data?.rows ?? []) as Installment[];
    rows.push(...batch);
    if (batch.length < 50 || rows.length >= Number(data?.total ?? 0)) break;
  }
  const [sales, { data: stores }] = await Promise.all([loadSaleContexts(client, rows.map((row) => row.sale_id)), loadOperatorStoreOptions(client)]);
  const storeName = new Map((stores ?? []).map((row) => [row.id, row.name as string]));
  const header = ["Cliente", "Protocolo", "Loja", "Parcela", "Vencimento", "Valor (R$)", "Situação"];
  return auditedCsvResponse(client, request, "operador/financeiro/recebimentos", `recebimentos-${view.key}.csv`, header, rows.map((row) => {
    const sale = sales.get(row.sale_id);
    const status = row.status === "paid" ? "Paga" : row.due_on < today ? "Em atraso" : "A vencer";
    return [sale?.customerName ?? "", sale?.protocol ?? "", storeName.get(row.store_id) ?? "", `${row.installment_number}/${sale?.installmentCount ?? ""}`, csvDay(row.due_on), csvMoney(row.amount_cents), status];
  }));
}
