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

// Change-feed cursors carry m: "c" so a cursor from one mode is refused by the other.
const cursorPosition = position.extend({ m: z.literal("c").optional() });
const encodeCursor = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");

function readCursor(raw: string) {
  if (!cursorParam.safeParse(raw).success) return null;
  try {
    const parsed = cursorPosition.safeParse(JSON.parse(Buffer.from(raw, "base64url").toString("utf8")));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export async function listStoreApiResources(request: Request, resource: keyof typeof pages) {
  const authorized = await authorizeStoreApi(request, `${resource}:ler`);
  if (authorized.kind !== "ok") return apiAuthProblem(authorized);
  const query = new URL(request.url).searchParams;
  // alterados_desde switches to the change feed: records created or changed since the date, oldest change first.
  const changes = query.has("alterados_desde");
  const since = instant.safeParse(query.get(changes ? "alterados_desde" : "desde"));
  const rawLimit = query.get("limite") ?? "50";
  const cursor = query.get("cursor");
  const before = cursor === null ? null : readCursor(cursor);
  if (!since.success || !limitParam.safeParse(rawLimit).success || (cursor !== null && (!before || (before.m === "c") !== changes))
    || (changes && query.has("desde"))
    || ["desde", "alterados_desde", "limite", "cursor"].some(name => query.getAll(name).length > 1)) return apiProblem("invalid_query");
  const admin = createSupabaseAdminClient();
  if (!admin) return apiProblem("api_unavailable");
  if (changes) return listStoreApiChanges(admin, authorized.keyId, resource, since.data, Number(rawLimit), before, cursor);
  try {
    const { data, error } = await admin.rpc("list_store_api_resources", { p_key_id: authorized.keyId, p_resource: resource,
      p_since: since.data, p_limit: Number(rawLimit), p_before_at: before?.created_at ?? null, p_before_id: before?.id ?? null });
    if (error) return databaseProblem(error.code);
    const parsed = z.object({ data: pages[resource], next_position: position.nullable() }).safeParse(data);
    if (!parsed.success) return apiProblem("api_unavailable");
    const nextCursor = parsed.data.next_position ? encodeCursor(parsed.data.next_position) : null;
    return Response.json({ data: parsed.data.data, next_cursor: nextCursor }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return apiProblem("api_unavailable");
  }
}

async function listStoreApiChanges(admin: NonNullable<ReturnType<typeof createSupabaseAdminClient>>, keyId: string, resource: keyof typeof pages,
  since: string, limit: number, after: { created_at: string; id: string } | null, cursor: string | null) {
  try {
    const { data, error } = await admin.rpc("list_store_api_changes", { p_key_id: keyId, p_resource: resource, p_since: since, p_limit: limit,
      p_after_at: after?.created_at ?? null, p_after_id: after?.id ?? null });
    if (error) return databaseProblem(error.code);
    const parsed = z.object({ data: pages[resource], next_position: position.nullable(), has_more: z.boolean() }).safeParse(data);
    if (!parsed.success) return apiProblem("api_unavailable");
    // With nothing new the same cursor comes back, so the integration can always store the last one it received.
    const nextCursor = parsed.data.next_position ? encodeCursor({ ...parsed.data.next_position, m: "c" }) : cursor;
    return Response.json({ data: parsed.data.data, next_cursor: nextCursor, has_more: parsed.data.has_more }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return apiProblem("api_unavailable");
  }
}
