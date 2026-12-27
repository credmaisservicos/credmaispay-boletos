import { product, sku } from "@/lib/store/api-contract";
import { writeStoreApiRows } from "@/lib/store/api-write";
import { authorizeStoreApi } from "@/lib/store/api-auth";
import { apiAuthProblem, apiProblem } from "@/lib/store/api-http";
import { proxyStoreApiList, proxyStoreApiProductImport } from "@/lib/store/api-go-proxy";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

async function getProductFromNext(request: Request) {
  const auth = await authorizeStoreApi(request, "produtos:ler");
  if (auth.kind !== "ok") return apiAuthProblem(auth);
  const values = new URL(request.url).searchParams.getAll("sku");
  const parsed = sku.safeParse(values.length === 1 ? values[0] : null);
  if (!parsed.success) return apiProblem("invalid_query");
  const admin = createSupabaseAdminClient();
  if (!admin) return apiProblem("api_unavailable");
  try {
    const { data, error } = await admin.rpc("read_store_api_product", { p_key_id: auth.keyId, p_sku: parsed.data });
    if (error?.code === "42501") return apiProblem("insufficient_scope");
    if (error) return apiProblem("api_unavailable");
    if (data === null) return apiProblem("product_not_found");
    const parsedProduct = product.safeParse(data);
    return parsedProduct.success ? Response.json(parsedProduct.data, { headers: { "Cache-Control": "no-store" } }) : apiProblem("api_unavailable");
  } catch {
    return apiProblem("api_unavailable");
  }
}

export function GET(request: Request) {
  return proxyStoreApiList(request, "produtos", () => getProductFromNext(request));
}

export function POST(request: Request) {
  return proxyStoreApiProductImport(request, () => writeStoreApiRows(request, "produtos"));
}
