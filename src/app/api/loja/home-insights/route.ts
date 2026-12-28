import { requireStore } from "@/lib/store/context";
import { storeCan } from "@/lib/store/permissions";

/** Optional dashboard analysis, loaded after the main store page has rendered. */
export async function GET(request: Request) {
  const { client, membership, storeId } = await requireStore();
  const canReadCustomers = storeCan(membership, "clientes_ler");
  const canSell = storeCan(membership, "vender");
  const backendURL = process.env.GO_BACKEND_INTERNAL_URL?.trim();
  if (backendURL) {
    const { data: { session } } = await client.auth.getSession();
    if (!session?.access_token) return new Response("Acesso negado.", { status: 403 });
    try {
      const base = new URL(backendURL);
      if (!["http:", "https:"].includes(base.protocol) || base.username || base.password || base.search || base.hash) throw new Error("invalid internal Go backend URL");
      const upstream = await fetch(new URL("/api/loja/home-insights", base), {
        method: "GET",
        headers: { authorization: `Bearer ${session.access_token}`, "x-active-store": storeId },
        cache: "no-store",
        redirect: "manual",
        signal: AbortSignal.any([request.signal, AbortSignal.timeout(5_000)]),
      });
      if (upstream.status >= 500) {
        await upstream.body?.cancel();
        throw new Error("Go home insights unavailable");
      }
      const headers = new Headers();
      for (const name of ["cache-control", "content-type"]) {
        const value = upstream.headers.get(name);
        if (value) headers.set(name, value);
      }
      return new Response(upstream.body, { status: upstream.status, headers });
    } catch { /* Read-only insights can safely use the existing Next implementation. */ }
  }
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
