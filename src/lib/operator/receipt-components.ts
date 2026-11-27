import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { storeFilterDay } from "@/lib/store/list-filters";
import { readPortfolioFilter } from "./portfolio-report";

const cents = z.int().nonnegative();
const monthly = z.array(z.object({ month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-01$/), received_cents: cents,
  principal_cents: cents, contract_charges_cents: cents, late_charges_cents: cents, unallocated_cents: cents,
  missing_amount_count: cents, refunds_cents: cents, bureau_cost_cents: cents }));

export function readReceiptFilters(params: { de?: unknown; ate?: unknown; loja?: unknown; segmento?: unknown }, today: string) {
  const defaultPeriod = params.de === undefined && params.ate === undefined;
  const from = defaultPeriod ? `${today.slice(0, 7)}-01` : storeFilterDay(typeof params.de === "string" ? params.de : undefined);
  const to = defaultPeriod ? today : storeFilterDay(typeof params.ate === "string" ? params.ate : undefined);
  const portfolio = readPortfolioFilter(params);
  return { ...portfolio, from, to, valid: Boolean(portfolio.valid && from && to && from <= to && to <= today
    && Date.parse(to) - Date.parse(from) <= 800 * 86_400_000) };
}

export async function loadReceiptComponents(client: SupabaseClient, filter: ReturnType<typeof readReceiptFilters>) {
  if (!filter.valid) return null;
  try {
    const { data, error } = await client.rpc("operator_receipt_components", {
      p_from: filter.from, p_to: filter.to, p_store_id: filter.store, p_segment: filter.segment,
    });
    if (error) return null;
    const parsed = monthly.safeParse(data);
    const first = filter.from.slice(0, 7), last = filter.to.slice(0, 7);
    const expectedMonths = 1 + (Number(last.slice(0, 4)) - Number(first.slice(0, 4))) * 12
      + Number(last.slice(5, 7)) - Number(first.slice(5, 7));
    if (parsed.success && parsed.data.length === expectedMonths && new Set(parsed.data.map(row => row.month)).size === expectedMonths
      && parsed.data.every(row => row.month.slice(0, 7) >= first && row.month.slice(0, 7) <= last
        && row.received_cents === row.principal_cents + row.contract_charges_cents + row.late_charges_cents + row.unallocated_cents)) return parsed.data;
  } catch { /* The report does not derive amounts when the database read fails. */ }
  return null;
}
