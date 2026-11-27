import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { storeFilterDay } from "@/lib/store/list-filters";

const movementKinds = ["open", "supply", "expense", "withdrawal", "close"] as const;
export const cashMovementKind = z.enum(movementKinds);
export type CashMovementKind = z.infer<typeof cashMovementKind>;
export const CASH_MOVEMENT_LABELS: Record<CashMovementKind | "retail_sale", string> = {
  open: "Abertura", close: "Fechamento", supply: "Suprimento", expense: "Saída", withdrawal: "Sangria", retail_sale: "Venda em dinheiro",
};
export const CASH_REGISTER_PAGE_SIZE = 50;
const cents = z.int();
const timestamp = z.string().refine(value => Number.isFinite(Date.parse(value)));
const report = z.object({
  active: z.object({ id: z.uuid(), opening_cents: cents, opened_at: timestamp, sales_cents: cents, expected_cents: cents, revision: z.int().nonnegative() }).nullable(),
  count: z.int().nonnegative(),
  page: z.int().positive(),
  rows: z.array(z.object({
    id: z.uuid(), session_id: z.uuid(), kind: z.enum([...movementKinds, "retail_sale"]), happened_at: timestamp,
    amount_cents: cents, reason: z.string().nullable(), expected_cents: cents.nullable(), difference_cents: cents.nullable(),
  })),
});

export function readCashRegisterPeriod(params: { de?: unknown; ate?: unknown }, today: string) {
  if (params.de === undefined && params.ate === undefined) return { from: today, to: today, valid: true };
  const from = storeFilterDay(typeof params.de === "string" ? params.de : undefined);
  const to = storeFilterDay(typeof params.ate === "string" ? params.ate : undefined);
  return { from, to, valid: Boolean(from && to && from <= to && to <= today) };
}

export async function loadCashRegister(client: SupabaseClient, period: ReturnType<typeof readCashRegisterPeriod>, page = 1, exporting = false) {
  if (!period.valid) return { data: null, error: { code: "22023" } };
  try {
    const { data, error } = await client.rpc("store_cash_register", { p_from: period.from, p_to: period.to, p_page: page, p_export: exporting });
    if (error) return { data: null, error };
    const parsed = report.safeParse(data);
    if (parsed.success) {
      const { rows, count, page } = parsed.data;
      const expected = exporting ? count : Math.min(CASH_REGISTER_PAGE_SIZE, count - (page - 1) * CASH_REGISTER_PAGE_SIZE);
      if (rows.length === expected && new Set(rows.map(row => row.id)).size === rows.length) return { data: parsed.data, error: null };
    }
  } catch { /* Without a complete statement there is nothing to display or export. */ }
  return { data: null, error: { code: "INVALID_RESPONSE" } };
}
