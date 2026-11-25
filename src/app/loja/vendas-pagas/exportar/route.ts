import { requireStoreCan } from "@/lib/store/context";
import { storeCan } from "@/lib/store/permissions";
import { csvDateTime, csvMoney, csvResponse } from "@/lib/csv";
import { RETAIL_METHOD_LABELS, shiftDay } from "@/lib/store/daily-cash";
import { normalizeRetailSalesFilters } from "@/lib/store/retail-sales.mjs";

/** Export the active store's paid retail sales using the same filters as its history page. */
export async function GET(request: Request) {
  const { client, storeId, membership } = await requireStoreCan("propostas_ler");
  const override = "staff_permissions" in membership ? membership.staff_permissions?.financeiro_exportar : undefined;
  if (!(override ?? storeCan(membership, "propostas_exportar"))) {
    return new Response("Acesso negado.", { status: 403 });
  }

  const filters = normalizeRetailSalesFilters(Object.fromEntries(new URL(request.url).searchParams));
  if (filters.invalidRange) return new Response("Confira as datas do filtro.", { status: 400 });

  let query = client.from("store_retail_sales")
    .select("id,paid_at,payment_method,total_cents,customer_name,customer_phone", { count: "exact" })
    .eq("store_id", storeId);
  if (filters.method) query = query.eq("payment_method", filters.method);
  if (filters.phone) query = query.ilike("customer_phone", `%${filters.phone}%`);
  else if (filters.q) query = query.ilike("customer_name", `%${filters.q}%`);
  if (filters.from) query = query.gte("paid_at", `${filters.from}T00:00:00-03:00`);
  if (filters.until) query = query.lt("paid_at", `${shiftDay(filters.until, 1)}T00:00:00-03:00`);

  const { data, error, count } = await query.order("paid_at", { ascending: false }).order("id", { ascending: false }).range(0, 5000);
  if (error || count == null) return new Response("Não foi possível gerar o arquivo.", { status: 503 });
  if (count > 5000) return new Response("O filtro encontrou mais de 5.000 vendas. Reduza o período ou a busca; nenhum arquivo parcial foi gerado.", { status: 413 });

  return csvResponse("vendas-pagas.csv", ["Venda", "Data", "Forma de pagamento", "Cliente", "Telefone", "Total (R$)"],
    (data ?? []).map((sale) => [sale.id, csvDateTime(sale.paid_at), RETAIL_METHOD_LABELS[sale.payment_method as keyof typeof RETAIL_METHOD_LABELS] ?? sale.payment_method, sale.customer_name, sale.customer_phone, csvMoney(sale.total_cents)]));
}
