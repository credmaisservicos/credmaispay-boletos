import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { operatorMonthRange } from "@/lib/operator-modules";
import type { Database } from "@/lib/supabase/database.types";

export const RECOVERY_PAGE_SIZE = 50;

export const RECOVERY_VIEWS = {
  perdas: { label: "Parcelas marcadas como perda", dateColumn: "written_off_at" },
  recuperadas: { label: "Parcelas recuperadas", dateColumn: "paid_at" },
  "saldo-perdas": { label: "Perdas ainda em aberto", dateColumn: "written_off_at" },
} as const;

export type RecoveryView = keyof typeof RECOVERY_VIEWS;

export function readRecoveryView(value: unknown): RecoveryView | null {
  return typeof value === "string" && Object.hasOwn(RECOVERY_VIEWS, value) ? value as RecoveryView : null;
}

export function readRecoveryPeriod(value: unknown, today: string) {
  const current = today.slice(0, 7);
  const requested = typeof value === "string" && value <= current ? operatorMonthRange(value) : null;
  const range = requested ?? operatorMonthRange(current)!;
  return { month: range.from.slice(0, 7), ...range };
}

export function recoveryHref(month: string, view?: RecoveryView, page = 1) {
  const params = new URLSearchParams({ mes: month, ...(view ? { visao: view } : {}), ...(view && page > 1 ? { pagina_recuperacao: String(page) } : {}) });
  return `/operador/vencidas?${params}#recuperacao`;
}

export async function loadRecovery(client: SupabaseClient<Database>, period: ReturnType<typeof readRecoveryPeriod>, view: RecoveryView | null, page: number) {
  const readRows = (selected: RecoveryView) => {
    const dateColumn = RECOVERY_VIEWS[selected].dateColumn;
    let query = client.from("installments")
      .select("id, sale_id, store_id, installment_number, amount_cents, paid_amount_cents, written_off_at, paid_at, due_on, stores(name)", { count: "exact" })
      .not("written_off_at", "is", null);
    if (selected === "saldo-perdas") {
      query = query.not("status", "in", "(paid,cancelled)");
    } else {
      // PostgreSQL uses the same local day boundary as write_off_summary.
      query = query.gte(dateColumn, `${period.from} 00:00:00 America/Sao_Paulo`).lte(dateColumn, `${period.to} 23:59:59.999999 America/Sao_Paulo`);
      if (selected === "recuperadas") query = query.eq("status", "paid");
    }
    return query.order(dateColumn, { ascending: false }).order("id").range((page - 1) * RECOVERY_PAGE_SIZE, page * RECOVERY_PAGE_SIZE - 1);
  };
  const [totals, result] = await Promise.all([
    client.rpc("write_off_summary", { p_from: period.from, p_to: period.to }),
    view ? readRows(view) : null,
  ]);
  return {
    summary: totals.error ? null : totals.data?.[0] ?? null,
    rows: result?.data ?? [],
    count: result?.count ?? null,
    error: result?.error ?? null,
  };
}
