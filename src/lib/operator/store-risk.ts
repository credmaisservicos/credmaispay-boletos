import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { operatorCan } from "@/lib/operator/permissions";
import { loadPortfolioReport } from "@/lib/operator/portfolio-report";
import { readVintageRows } from "@/lib/operator/vintage";

const portfolio = z.object({ store_id: z.uuid(), limit_cents: z.int().nonnegative(), open_cents: z.int().nonnegative() });
export type StoreCreditCeiling =
  | { kind: "configured"; limit_cents: number; open_cents: number }
  | { kind: "uncapped" | "unavailable" };

export async function loadStoreCreditCeiling(client: SupabaseClient, storeId: string, operatorRole: string | null | undefined): Promise<StoreCreditCeiling | null> {
  if (!operatorCan(operatorRole, "credit")) return null;
  try {
    const { data, error } = await client.rpc("store_credit_portfolios", { p_store_ids: [storeId] });
    if (!error && Array.isArray(data)) {
      if (data.length === 0) return { kind: "uncapped" };
      const row = portfolio.safeParse(data[0]);
      if (data.length === 1 && row.success && row.data.store_id === storeId) {
        return { kind: "configured", limit_cents: row.data.limit_cents, open_cents: row.data.open_cents };
      }
    }
  } catch { /* Keep the form and overview from treating a failed read as an uncapped unit. */ }
  return { kind: "unavailable" };
}

export async function loadOperatorStoreRisk(client: SupabaseClient, storeId: string) {
  const [report, vintage] = await Promise.all([
    loadPortfolioReport(client, { store: storeId, segment: null, valid: true }),
    Promise.resolve().then(() => client.rpc("vintage_installment_defaults", { p_store_id: storeId, p_segment: null, p_agent_id: null })).catch(() => null),
  ]);
  const aging = report?.aging.find(row => row.store_id === storeId);
  const overdueCents = aging ? aging.d1_30_cents + aging.d31_60_cents + aging.d61_90_cents + aging.d90_plus_cents : 0;
  return {
    delinquency: report && aging ? { asOf: report.as_of, openCents: aging.current_cents + overdueCents,
      overdueCents, overdueCount: aging.overdue_count } : null,
    vintage: vintage?.error ? null : readVintageRows(vintage?.data),
  };
}

export type OperatorStoreRisk = Awaited<ReturnType<typeof loadOperatorStoreRisk>>;
