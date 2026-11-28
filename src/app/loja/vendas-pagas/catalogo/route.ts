import { z } from "zod";
import { isPreviewMode } from "@/lib/preview/client";
import { requireStore } from "@/lib/store/context";
import { storeCan } from "@/lib/store/permissions";
import { RETAIL_CATALOG_QUERY_LIMIT } from "@/lib/store/retail-catalog";

const requestQuery = z.object({
  q: z.string().trim().max(RETAIL_CATALOG_QUERY_LIMIT).default(""),
  pagina: z.coerce.number().int().min(1).max(100_000).default(1),
  produto: z.uuid().optional(),
});
const headers = { "Cache-Control": "private, no-store" };

export async function GET(request: Request) {
  const { client, storeId, membership } = await requireStore();
  if (!storeCan(membership, "produtos_ler") || !(storeCan(membership, "vendas_concluir") || storeCan(membership, "caixa_lancar"))) {
    return new Response(null, { status: 403, headers });
  }
  const params = requestQuery.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!params.success) return new Response(null, { status: 400, headers });
  const { q, pagina, produto } = params.data;

  const result = await isPreviewMode()
    ? await import("@/lib/preview/store-catalog").then(({ previewRetailCatalog }) => ({
      data: previewRetailCatalog(storeId, q, pagina, produto), error: null,
    }))
    : await client.rpc("store_retail_catalog", { p_query: q, p_page: pagina, p_product_id: produto ?? null });
  if (result.error) return new Response(null, { status: result.error.code === "42501" ? 403 : 503, headers });
  if (result.data === null) return new Response(null, { status: produto ? 404 : 503, headers });
  return Response.json(result.data, { headers });
}
