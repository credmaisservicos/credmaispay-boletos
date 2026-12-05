import { requireStore } from "@/lib/store/context";
import { storeCan } from "@/lib/store/permissions";

/** Optional dashboard analysis, loaded after the main store page has rendered. */
export async function GET() {
  const { client, membership, storeId } = await requireStore();
  const canReadCustomers = storeCan(membership, "clientes_ler");
  const canSell = storeCan(membership, "vender");
  const [benchmarks, birthdays, repurchase] = await Promise.all([
    client.rpc("store_benchmarks"),
    canReadCustomers
      ? client.rpc("store_customer_list", { p_store_id: storeId, p_query: "", p_filter: "aniversario_hoje", p_neighborhood: "", p_min_spent_cents: null, p_page: 1, p_page_size: 1 })
      : Promise.resolve({ data: null, error: null }),
    canReadCustomers && canSell
      ? client.rpc("store_repurchase_candidates")
      : Promise.resolve({ data: null, error: null }),
  ]);

  const benchmark = benchmarks.error ? null : benchmarks.data as { month_to_date_cents?: number; last_month_same_day_cents?: number } | null;
  return Response.json({
    canSell,
    monthToDateCents: benchmark?.month_to_date_cents ?? null,
    lastMonthSameDayCents: benchmark?.last_month_same_day_cents ?? null,
    birthdayCount: !canReadCustomers || birthdays.error ? null : Number(birthdays.data?.[0]?.total_count ?? 0),
    repurchaseCount: !canReadCustomers || !canSell || repurchase.error ? null : Array.isArray(repurchase.data) ? repurchase.data.length : 0,
  }, { headers: { "Cache-Control": "private, no-store" } });
}
