import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

const CHUNK_SIZE = 100;

/**
 * Selects rows whose `column` is in `ids`, split into batches so the PostgREST URL stays
 * short (500 UUIDs would be ~18 KB, beyond common proxy limits). Runs under the caller's RLS.
 */
export async function selectByIds<Row>(client: SupabaseClient, table: string, columns: string, ids: string[], column = "id", equals: Record<string, string> = {}) {
  const unique = [...new Set(ids.filter(Boolean))];
  if (!unique.length) return { data: [] as Row[], error: null };
  const chunks = Array.from({ length: Math.ceil(unique.length / CHUNK_SIZE) }, (_, index) => unique.slice(index * CHUNK_SIZE, (index + 1) * CHUNK_SIZE));
  const results = await Promise.all(chunks.map((chunk) => {
    let query = client.from(table).select(columns).in(column, chunk);
    for (const [key, value] of Object.entries(equals)) query = query.eq(key, value);
    return query;
  }));
  const error = results.find((result) => result.error)?.error ?? null;
  return { data: results.flatMap((result) => (result.data ?? []) as Row[]), error };
}
