import { z } from "zod";
import { BodyTooLargeError, readBoundedJson } from "@/lib/http/bounded-body";
import { authorizeStoreApi } from "@/lib/store/api-auth";
import { apiAuthProblem, apiProblem } from "@/lib/store/api-http";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

const sku = z.string().trim().min(1).max(60).regex(/^[^\p{Cc}]+$/u);
const product = z.object({ id: z.uuid(), name: z.string(), sku: z.string(), brand: z.string().nullable(), barcode: z.string().nullable(),
  price_cents: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER), active: z.boolean() });
const row = z.record(z.string(), z.unknown());
const importBody = z.union([row, z.array(row).min(1).max(500)]);
const count = z.number().int().nonnegative().max(500);
const imported = z.object({ status: z.literal("completed"), replayed: z.boolean(), result: z.object({ import_id: z.uuid(),
  created: count, updated: count, skipped: count, rejected: count, errors: z.array(z.object({ row: z.number().int().positive(), codes: z.array(z.string()) })).max(500) }) });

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

export async function POST(request: Request) {
  const auth = await authorizeStoreApi(request, "produtos:gravar");
  if (auth.kind !== "ok") return apiAuthProblem(auth);
  const key = request.headers.get("idempotency-key") ?? "";
  if (!/^[A-Za-z0-9._:-]{1,128}$/.test(key)) return apiProblem("idempotency_key_required");
  if (request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase() !== "application/json") return apiProblem("media_type");
  const modes = new URL(request.url).searchParams.getAll("modo");
  const mode = z.enum(["fill_missing", "overwrite"]).safeParse(modes.length > 1 ? null : modes[0] ?? "fill_missing");
  if (!mode.success) return apiProblem("invalid_query");
  let body: unknown;
  try {
    body = await readBoundedJson(request, 262144);
  } catch (error) {
    return apiProblem(error instanceof BodyTooLargeError ? "body_too_large" : "invalid_body");
  }
  const input = importBody.safeParse(body);
  if (!input.success) return apiProblem("invalid_body");
  const admin = createSupabaseAdminClient();
  if (!admin) return apiProblem("api_unavailable");
  try {
    const { data, error } = await admin.rpc("import_store_api_products", { p_key_id: auth.keyId, p_idempotency_key: key,
      p_rows: Array.isArray(input.data) ? input.data : [input.data], p_mode: mode.data });
    if (error?.code === "42501") return apiProblem("insufficient_scope");
    if (error?.code === "22023") return apiProblem("invalid_body");
    if (error?.code === "P0D05") return apiProblem("import_outdated");
    if (error) return apiProblem("api_unavailable");
    if (data?.status === "conflict") return apiProblem("idempotency_conflict");
    const output = imported.safeParse(data);
    if (!output.success) return apiProblem("api_unavailable");
    return Response.json(output.data.result, { headers: { "Cache-Control": "no-store",
      ...(output.data.replayed ? { "Idempotency-Replayed": "true" } : {}) } });
  } catch {
    return apiProblem("api_unavailable");
  }
}
