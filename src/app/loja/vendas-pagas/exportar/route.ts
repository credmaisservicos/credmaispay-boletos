import { requireStoreCan } from "@/lib/store/context";
import { storeCan } from "@/lib/store/permissions";
import { csvDateTime, csvMoney } from "@/lib/csv";
import { auditedCsvBatchResponse } from "@/lib/csv-batches";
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
  const changed = Symbol("sales changed");
  async function* csvBatches() {
    let expectedCount: number | null = null;
    const seen = new Set<string>();
    const batchSize = 1000;
    for (let from = 0; ; from += batchSize) {
      const page = await query.range(from, from + batchSize - 1);
      if (page.error || !Array.isArray(page.data) || page.count === null) {
        throw page.error ?? new Error("Incomplete retail sales page");
      }
      if (expectedCount !== null && page.count !== expectedCount) throw changed;
      expectedCount = page.count;
      const rows = page.data.map((sale) => {
        if (seen.has(sale.id)) throw changed;
        seen.add(sale.id);
        return [sale.id, csvDateTime(sale.paid_at), RETAIL_METHOD_LABELS[sale.payment_method as keyof typeof RETAIL_METHOD_LABELS] ?? sale.payment_method,
          sale.customer_name, sale.customer_phone, csvMoney(sale.total_cents)];
      });
      yield rows;
      if (rows.length < batchSize) break;
    }
    if (seen.size !== expectedCount) throw changed;
  }

  try {
    return await auditedCsvBatchResponse(client, request, "loja/vendas-pagas", "vendas-pagas.csv",
      ["Venda", "Data", "Forma de pagamento", "Cliente", "Telefone", "Total (R$)"], csvBatches());
  } catch (error) {
    return error === changed
      ? new Response("O hist\u00f3rico mudou durante a exporta\u00e7\u00e3o. Atualize e tente novamente.", { status: 409 })
      : new Response("N\u00e3o foi poss\u00edvel gerar o arquivo.", { status: 503 });
  }
}
