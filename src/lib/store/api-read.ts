import "server-only";
import { z } from "zod";
import { authorizeStoreApi } from "@/lib/store/api-auth";
import { cursorParam, instant, limitParam, lookup, pages, position } from "@/lib/store/api-contract";
import { apiAuthProblem, apiProblem } from "@/lib/store/api-http";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

function databaseProblem(code: string | undefined) {
  if (code === "42501") return apiProblem("insufficient_scope");
  if (code === "22023") return apiProblem("invalid_query");
  return apiProblem("api_unavailable");
}

export async function lookupStoreApiResource(request: Request, resource: keyof typeof lookup, raw: string) {
  const authorized = await authorizeStoreApi(request, `${resource}:ler`);
  if (authorized.kind !== "ok") return apiAuthProblem(authorized);
  const key = lookup[resource].field.safeParse(raw);
  if (!key.success) return apiProblem("invalid_query");
  const admin = createSupabaseAdminClient();
  if (!admin) return apiProblem("api_unavailable");
  try {
    const { data, error } = await admin.rpc("lookup_store_api_resource", { p_key_id: authorized.keyId, p_resource: resource, p_lookup: key.data });
    if (error) return databaseProblem(error.code);
    if (data === null) return apiProblem("resource_not_found");
    const parsed = lookup[resource].data.safeParse(data);
    return parsed.success ? Response.json(parsed.data, { headers: { "Cache-Control": "no-store" } }) : apiProblem("api_unavailable");
  } catch {
    return apiProblem("api_unavailable");
  }
}

function readCursor(raw: string) {
  if (!cursorParam.safeParse(raw).success) return null;
  try {
    const parsed = position.safeParse(JSON.parse(Buffer.from(raw, "base64url").toString("utf8")));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export async function listStoreApiResources(request: Request, resource: keyof typeof pages) {
  const authorized = await authorizeStoreApi(request, `${resource}:ler`);
  if (authorized.kind !== "ok") return apiAuthProblem(authorized);
  const query = new URL(request.url).searchParams;
  const since = instant.safeParse(query.get("desde"));
  const rawLimit = query.get("limite") ?? "50";
  const cursor = query.get("cursor");
  const before = cursor === null ? null : readCursor(cursor);
  if (!since.success || !limitParam.safeParse(rawLimit).success || (cursor !== null && !before)
    || ["desde", "limite", "cursor"].some(name => query.getAll(name).length > 1)) return apiProblem("invalid_query");
  const admin = createSupabaseAdminClient();
  if (!admin) return apiProblem("api_unavailable");
  try {
    const { data, error } = await admin.rpc("list_store_api_resources", { p_key_id: authorized.keyId, p_resource: resource,
      p_since: since.data, p_limit: Number(rawLimit), p_before_at: before?.created_at ?? null, p_before_id: before?.id ?? null });
    if (error) return databaseProblem(error.code);
    const parsed = z.object({ data: pages[resource], next_position: position.nullable() }).safeParse(data);
    if (!parsed.success) return apiProblem("api_unavailable");
    const nextCursor = parsed.data.next_position ? Buffer.from(JSON.stringify(parsed.data.next_position)).toString("base64url") : null;
    return Response.json({ data: parsed.data.data, next_cursor: nextCursor }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return apiProblem("api_unavailable");
  }
}
