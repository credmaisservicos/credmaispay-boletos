import { z } from "zod";
import { writeStoreApiRows } from "@/lib/store/api-write";
import { authorizeStoreApi } from "@/lib/store/api-auth";
import { apiAuthProblem, apiProblem } from "@/lib/store/api-http";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

const sku = z.string().trim().min(1).max(60).regex(/^[^\p{Cc}]+$/u);
const product = z.object({ id: z.uuid(), name: z.string(), sku: z.string(), brand: z.string().nullable(), barcode: z.string().nullable(),
  price_cents: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER), active: z.boolean() });

export async function GET(request: Request) {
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

export function POST(request: Request) {
  return writeStoreApiRows(request, "produtos");
}
