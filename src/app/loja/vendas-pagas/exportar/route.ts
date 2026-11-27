import { requireStoreCan } from "@/lib/store/context";
import { storeCan } from "@/lib/store/permissions";
import { csvDateTime, csvMoney, auditedCsvResponse } from "@/lib/csv";
import { selectAllPages } from "@/lib/queries/batch";
import { RETAIL_METHOD_LABELS, shiftDay } from "@/lib/store/daily-cash";
import { normalizeRetailSalesFilters } from "@/lib/store/retail-sales.mjs";

/** Export the active store's paid retail sales using the same filters as its history page. */
export async function GET(request: Request) {
  const { client, storeId, membership } = await requireStoreCan("propostas_ler");
  if (!storeCan(membership, "financeiro_exportar")) {
    return new Response("Acesso negado.", { status: 403 });
  }

  const filters = normalizeRetailSalesFilters(Object.fromEntries(new URL(request.url).searchParams));
  if (filters.invalidRange) return new Response("Confira as datas do filtro.", { status: 400 });

  let query = client.from("store_retail_sales")
    .select("id,paid_at,payment_method,total_cents,customer_name,customer_phone", { count: "exact" })
    .eq("store_id", storeId)
    .lte("created_at", new Date().toISOString());
  if (filters.method) query = query.eq("payment_method", filters.method);
  if (filters.phone) query = query.ilike("customer_phone", `%${filters.phone}%`);
  else if (filters.q) query = query.ilike("customer_name", `%${filters.q}%`);
  if (filters.from) query = query.gte("paid_at", `${filters.from}T00:00:00-03:00`);
  if (filters.until) query = query.lt("paid_at", `${shiftDay(filters.until, 1)}T00:00:00-03:00`);

  query = query.order("paid_at", { ascending: false }).order("id", { ascending: false });
  let expectedCount: number | null = null;
  const changed = Symbol("sales changed");
  const { data, error } = await selectAllPages(async (from, to) => {
    const page = await query.range(from, to);
    if (page.error || page.count === null) return { data: null, error: page.error ?? "missing_count" };
    if (expectedCount !== null && page.count !== expectedCount) return { data: null, error: changed };
    expectedCount = page.count;
    return page;
  }, Infinity);
  if (error && error !== changed) return new Response("Não foi possível gerar o arquivo.", { status: 503 });
  if (error === changed || data.length !== expectedCount || new Set(data.map(sale => sale.id)).size !== data.length) {
    return new Response("O histórico mudou durante a exportação. Atualize e tente novamente.", { status: 409 });
  }

  return auditedCsvResponse(client, request, "loja/vendas-pagas", "vendas-pagas.csv", ["Venda", "Data", "Forma de pagamento", "Cliente", "Telefone", "Total (R$)"],
    data.map((sale) => [sale.id, csvDateTime(sale.paid_at), RETAIL_METHOD_LABELS[sale.payment_method as keyof typeof RETAIL_METHOD_LABELS] ?? sale.payment_method, sale.customer_name, sale.customer_phone, csvMoney(sale.total_cents)]));
}
