import "server-only";
import { BodyTooLargeError, readBoundedJson } from "@/lib/http/bounded-body";
import { authorizeStoreApi } from "@/lib/store/api-auth";
import { idempotencyParam, importBody, imported, legalBasisParam, modeParam } from "@/lib/store/api-contract";
import { apiAuthProblem, apiProblem } from "@/lib/store/api-http";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export async function writeStoreApiRows(request: Request, resource: "produtos" | "clientes") {
  const auth = await authorizeStoreApi(request, `${resource}:gravar`);
  if (auth.kind !== "ok") return apiAuthProblem(auth);
  const key = request.headers.get("idempotency-key") ?? "";
  if (!idempotencyParam.safeParse(key).success) return apiProblem("idempotency_key_required");
  if (resource === "clientes" && !legalBasisParam.safeParse(request.headers.get("x-legal-basis-confirmed")).success) return apiProblem("legal_basis_required");
  if (request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase() !== "application/json") return apiProblem("media_type");
  const modes = new URL(request.url).searchParams.getAll("modo");
  const mode = modeParam.safeParse(modes.length > 1 ? null : modes[0] ?? "fill_missing");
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
    const args = { p_key_id: auth.keyId, p_idempotency_key: key, p_rows: Array.isArray(input.data) ? input.data : [input.data], p_mode: mode.data };
    const { data, error } = resource === "clientes" ? await admin.rpc("import_store_api_customers", { ...args, p_basis_confirmed: true })
      : await admin.rpc("import_store_api_products", args);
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
