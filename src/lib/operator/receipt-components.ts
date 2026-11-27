import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { storeFilterDay } from "@/lib/store/list-filters";
import { readPortfolioFilter } from "./portfolio-report";

const whole = z.int().nonnegative();
const monthStart = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-01$/);
const monthly = z.array(z.object({ month: monthStart, received_cents: whole,
  principal_cents: whole, contract_charges_cents: whole, late_charges_cents: whole, unallocated_cents: whole,
  missing_amount_count: whole, refunds_cents: whole, bureau_cost_cents: whole }));
const statementUsage = z.array(z.object({ month: monthStart, statement_count: whole, input_tokens: whole, output_tokens: whole })
  .refine(row => (row.statement_count > 0) === (row.input_tokens > 0 || row.output_tokens > 0)));

export function readReceiptFilters(params: { de?: unknown; ate?: unknown; loja?: unknown; segmento?: unknown }, today: string) {
  const defaultPeriod = params.de === undefined && params.ate === undefined;
  const from = defaultPeriod ? `${today.slice(0, 7)}-01` : storeFilterDay(typeof params.de === "string" ? params.de : undefined);
  const to = defaultPeriod ? today : storeFilterDay(typeof params.ate === "string" ? params.ate : undefined);
  const portfolio = readPortfolioFilter(params);
  return { ...portfolio, from, to, valid: Boolean(portfolio.valid && from && to && from <= to && to <= today
    && Date.parse(to) - Date.parse(from) <= 800 * 86_400_000) };
}

type ReceiptFilter = ReturnType<typeof readReceiptFilters>;

function coversPeriod(rows: { month: string }[], filter: ReceiptFilter) {
  const first = filter.from.slice(0, 7), last = filter.to.slice(0, 7);
  const expectedMonths = 1 + (Number(last.slice(0, 4)) - Number(first.slice(0, 4))) * 12
    + Number(last.slice(5, 7)) - Number(first.slice(5, 7));
  return rows.length === expectedMonths && new Set(rows.map(row => row.month)).size === expectedMonths
    && rows.every(row => row.month.slice(0, 7) >= first && row.month.slice(0, 7) <= last);
}

export async function loadReceiptComponents(client: SupabaseClient, filter: ReceiptFilter) {
  if (!filter.valid) return null;
  try {
    const { data, error } = await client.rpc("operator_receipt_components", {
      p_from: filter.from, p_to: filter.to, p_store_id: filter.store, p_segment: filter.segment,
    });
    if (error) return null;
    const parsed = monthly.safeParse(data);
    if (parsed.success && coversPeriod(parsed.data, filter)
      && parsed.data.every(row => row.received_cents === row.principal_cents + row.contract_charges_cents + row.late_charges_cents + row.unallocated_cents)) return parsed.data;
  } catch { /* The report does not derive amounts when the database read fails. */ }
  return null;
}

export async function loadStatementAiUsage(client: SupabaseClient, filter: ReceiptFilter) {
  if (!filter.valid) return null;
  try {
    const { data, error } = await client.rpc("operator_statement_ai_usage", {
      p_from: filter.from, p_to: filter.to, p_store_id: filter.store, p_segment: filter.segment,
    });
    if (error) return null;
    const parsed = statementUsage.safeParse(data);
    if (parsed.success && coversPeriod(parsed.data, filter)) return parsed.data;
  } catch { /* A failed usage read is shown independently from receipts. */ }
  return null;
}
