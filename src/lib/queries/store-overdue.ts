import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { searchTerm } from "@/lib/security/document-ref.mjs";
import type { Database } from "@/lib/supabase/database.types";
import { parseMoneyCents } from "@/lib/ui/money";

export const STORE_OVERDUE_PAGE_SIZE = 20;
const EXPORT_LIMIT = 10_000;

const row = z.object({
  id: z.uuid(), full_name: z.string(), cpf: z.string().optional(), phone: z.string().optional(), neighborhood: z.string().nullish(),
  oldest_due_on: z.iso.date(), overdue_days: z.number().int().positive(), overdue_count: z.number().int().positive(),
  overdue_cents: z.number().int().nonnegative(),
});
const result = z.object({ rows: z.array(row), count: z.number().int().nonnegative(), page: z.number().int().positive() });

export function readStoreOverdueFilters(params: Record<string, string | string[] | undefined>) {
  const { term, ref } = searchTerm(params);
  const days = typeof params.dias === "string" ? params.dias.trim() : "";
  const amount = typeof params.valor === "string" ? params.valor.trim() : "";
  const minDays = /^[1-9]\d{0,4}$/.test(days) ? Number(days) : null;
  const minCents = amount ? parseMoneyCents(amount) : null;
  const valid = [params.q, params.ref, params.dias, params.valor].every(value => value === undefined || typeof value === "string")
    && (params.ref === undefined || Boolean(ref)) && (!days || minDays !== null)
    && (minCents === null || (Number.isSafeInteger(minCents) && minCents >= 0));
  const query = new URLSearchParams();
  if (ref) query.set("ref", ref);
  else if (term) query.set("q", term);
  if (minDays !== null) query.set("dias", String(minDays));
  if (Number.isSafeInteger(minCents)) query.set("valor", amount);
  return { valid, term, minDays, minCents, query, days, amount };
}

export async function loadStoreOverdue(client: SupabaseClient<Database>, filters: ReturnType<typeof readStoreOverdueFilters>, page = 1, exporting = false) {
  if (!filters.valid) return { data: null, error: { code: "22023" } };
  const { data, error } = await client.rpc("store_overdue_customers", {
    p_query: filters.term, p_min_days: filters.minDays, p_min_cents: filters.minCents, p_page: page, p_export: exporting,
  });
  if (error) return { data: null, error };
  const parsed = result.safeParse(data);
  if (!parsed.success || parsed.data.rows.length > parsed.data.count
    || parsed.data.rows.length > (exporting ? EXPORT_LIMIT : STORE_OVERDUE_PAGE_SIZE)
    || (exporting && parsed.data.rows.length !== parsed.data.count)) {
    return { data: null, error: { code: "INVALID_RESPONSE" } };
  }
  return { data: parsed.data, error: null };
}
