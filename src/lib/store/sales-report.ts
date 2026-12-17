import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { shiftDay } from "@/lib/store/daily-cash";
import { storeFilterDay } from "@/lib/store/list-filters";
import { STORE_SEGMENTS } from "@/lib/store/registration";

export const SALES_REPORT_SHORTCUTS = [[7, "7 dias"], [30, "30 dias"], [90, "90 dias"], [180, "180 dias"], [365, "12 meses"]] as const;
export const REPORT_GROUP_LABELS = { seller: "Vendedor", product: "Produto", segment: "Segmento" } as const;
export const REPORT_CHANNEL_LABELS = { credit: "Crediário", retail: "Balcão" } as const;
const count = z.int().nonnegative();
const periodSchema = z.object({ offset: z.int(), submitted: count, approved: count, rejected: count, sales: count, sales_cents: count,
  avg_minutes: count.nullable() });
const insightsSchema = z.object({ forms: count, forms_converted: count, submitted: count, sales: count, avg_ticket_cents: count,
  avg_installments: z.number().nonnegative(), by_hour: z.record(z.string(), count), by_weekday: z.record(z.string(), count) });
const groupSchema = z.object({ dimension: z.enum(["seller", "product", "segment"]), channel: z.enum(["credit", "retail"]),
  label: z.string(), quantity: count, amount_cents: count });
const resultSchema = z.object({ credit_cents: count, retail_cents: count, commission_cents: count,
  fee_cents: count.nullable(), consultation_cents: count.nullable(), result_cents: z.int().nullable() });
const reportSchema = z.object({ periods: z.tuple([periodSchema, periodSchema]), insights: insightsSchema.nullable(), groups: z.array(groupSchema),
  financial_result: resultSchema.optional() });
export type SalesReportPeriod = z.infer<typeof periodSchema>;
type SalesReportGroup = z.infer<typeof groupSchema>;

export const salesReportGroupLabel = (row: SalesReportGroup) => row.dimension === "segment" && Object.hasOwn(STORE_SEGMENTS, row.label) ? STORE_SEGMENTS[row.label] : row.label;

export function salesResultLines(result: z.infer<typeof resultSchema>) {
  const deduction = (value: number | null) => value ? -value : value;
  return [
    { label: "Vendas no crediário", cents: result.credit_cents },
    { label: "Vendas no balcão", cents: result.retail_cents },
    { label: "Comissão CredCompras", cents: deduction(result.commission_cents) },
    { label: "Mensalidades", cents: deduction(result.fee_cents) },
    { label: "Consultas de crédito", cents: deduction(result.consultation_cents) },
    { label: "Resultado após tarifas e consultas", cents: result.result_cents },
  ];
}

export function readSalesReportPeriod(params: { de?: unknown; ate?: unknown; desde?: unknown; dias?: unknown }, today: string) {
  const custom = params.de !== undefined || params.ate !== undefined || params.desde !== undefined;
  const shortcut = SALES_REPORT_SHORTCUTS.find(([days]) => String(days) === params.dias)?.[0] ?? 30;
  const selectedFrom = params.de ?? params.desde;
  const selectedTo = params.ate ?? (params.desde !== undefined ? today : undefined);
  const from = custom ? storeFilterDay(typeof selectedFrom === "string" ? selectedFrom : undefined) : shiftDay(today, 1 - shortcut);
  const to = custom ? storeFilterDay(typeof selectedTo === "string" ? selectedTo : undefined) : today;
  const days = from && to && from <= to ? Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1 : 0;
  const previousFrom = days ? shiftDay(from, -days) : "";
  const previousTo = days ? shiftDay(from, -1) : "";
  return { from, to, days, previousFrom, previousTo, shortcut: custom ? null : shortcut,
    valid: Boolean(days && to <= today && storeFilterDay(previousFrom)) };
}

export async function loadSalesReport(client: SupabaseClient, dates: ReturnType<typeof readSalesReportPeriod>, exporting = false) {
  if (!dates.valid) return { data: null, error: { code: "22023" } };
  try {
    const { data, error } = await client.rpc("store_sales_report", { p_from: dates.from, p_to: dates.to, p_export: exporting });
    if (error) return { data: null, error };
    const parsed = reportSchema.safeParse(data);
    if (parsed.success && parsed.data.periods[0].offset === 0 && parsed.data.periods[1].offset === 1) return { data: parsed.data, error: null };
  } catch { /* The report needs a complete response from the authorized unit. */ }
  return { data: null, error: { code: "INVALID_RESPONSE" } };
}
