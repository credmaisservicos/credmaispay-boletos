import { getAccessContext } from "@/lib/auth/access";
import { auditedCsvResponse, csvDay, csvMoney } from "@/lib/csv";
import { operatorCan } from "@/lib/operator/permissions";
import { invalidReceivableFilter, receivablePeriod, receivableView } from "@/lib/operator/receivables";
import { loadSaleContextResult } from "@/lib/queries/billing";
import { loadOperatorStoreOptions } from "@/lib/queries/operator-stores";
import { parseUnitId } from "@/lib/store/active-unit.mjs";
import { todayInBrazil } from "@/lib/ui/labels";

type Installment = { id: string; store_id: string; sale_id: string; installment_number: number; due_on: string; period_day: string; kind: "installment" | "agreement" | "agreement_entry"; amount_cents: number; status: string };
const MAX_PAGES = 200; // 50 per page: up to 10,000 installments per file.

/** The current Recebimentos view (upcoming, overdue or paid) as CSV, with the same store filter. */
export async function GET(request: Request) {
  const context = await getAccessContext();
  // Customers of every store: finance and admin only, like the overdue export.
  if (!context?.membership?.active || context.membership.role !== "operator" || !operatorCan(context.membership.operator_role, "finance")) return new Response("Acesso negado.", { status: 403 });
  const params = new URL(request.url).searchParams;
  const view = receivableView(params.get("ver") ?? undefined);
  const store = parseUnitId(params.get("loja") ?? undefined) ?? null;
  if (["ver", "de", "ate", "loja", "q"].some(key => params.getAll(key).length > 1)
    || invalidReceivableFilter(Object.fromEntries(params), store)) {
    return new Response("Revise os filtros antes de exportar.", { status: 400 });
  }
  const period = receivablePeriod(params.get("de"), params.get("ate"));
  const search = (params.get("q") ?? "").trim().slice(0, 100);
  const today = todayInBrazil();
  const { client } = context;
  const rows: Installment[] = [];
  const ids = new Set<string>();
  let expected: number | undefined;
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const { data, error } = await client.rpc("operator_billing_installment_page", { p_today: today, p_store_id: store, p_day: null, p_filter: `recebimentos:${view.key}`, p_query: search, p_page: page, p_from: period.from || null, p_to: period.to || null });
    if (error || !Array.isArray(data?.rows) || !Number.isSafeInteger(data?.total)) return new Response("Não foi possível gerar o arquivo.", { status: 500 });
    if (Number(data?.total ?? 0) > MAX_PAGES * 50) return new Response("Limite de 10.000 parcelas por arquivo. Reduza o período ou selecione uma loja.", { status: 422 });
    const batch = (data?.rows ?? []) as Installment[];
    expected ??= Number(data.total);
    for (const item of batch) {
      if (!item.id || !item.period_day || ids.has(item.id) || expected !== Number(data.total)) {
        return new Response("A lista mudou. Atualize os recebimentos e exporte novamente.", { status: 409 });
      }
      ids.add(item.id);
    }
    rows.push(...batch);
    if (batch.length < 50 || rows.length >= Number(data?.total ?? 0)) break;
  }
  if (rows.length !== expected) return new Response("Lista incompleta. Atualize e tente novamente.", { status: 409 });
  const [{ contexts: sales, error: saleError }, { data: stores, error: storeError }] = await Promise.all([loadSaleContextResult(client, rows.map((row) => row.sale_id)), loadOperatorStoreOptions(client)]);
  if (saleError || storeError) return new Response("Falha ao consultar as vendas e lojas.", { status: 500 });
  const storeName = new Map((stores ?? []).map((row) => [row.id, row.name as string]));
  const header = ["Cliente", "Protocolo", "Loja", "Parcela", "Vencimento original", view.key === "pagos" ? "Pagamento" : "Vencimento útil", "Valor (R$)", "Situação"];
  return auditedCsvResponse(client, request, "operador/financeiro/recebimentos", `recebimentos-${view.key}.csv`, header, rows.map((row) => {
    const sale = sales.get(row.sale_id);
    const status = row.status === "paid" ? "Paga" : view.key === "atrasados" ? "Em atraso" : "A vencer";
    return [sale?.customerName ?? "", sale?.protocol ?? "", storeName.get(row.store_id) ?? "", row.kind === "agreement_entry" ? "Entrada do acordo" : row.kind === "agreement" ? `Acordo ${row.installment_number}` : `${row.installment_number}/${sale?.installmentCount ?? ""}`, csvDay(row.due_on), csvDay(row.period_day), csvMoney(row.amount_cents), status];
  }));
}
