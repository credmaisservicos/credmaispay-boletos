import { z } from "zod";
import { DATASETS } from "@/lib/operator/report-builder";

export type ReportDefinition = { base: string; de: string; ate: string; loja: string; status: string; c: string[] };

/** Stored presets are untrusted data; only existing datasets and column keys reach the report. */
export function parseReportDefinition(value: unknown): ReportDefinition | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  const base = typeof row.base === "string" && Object.hasOwn(DATASETS, row.base) ? row.base : "";
  if (!base) return null;
  const dataset = DATASETS[base];
  const text = (key: string) => typeof row[key] === "string" ? row[key] as string : "";
  const de = text("de"), ate = text("ate"), loja = text("loja"), status = text("status");
  if ((de && !z.iso.date().safeParse(de).success) || (ate && !z.iso.date().safeParse(ate).success) || (de && ate && ate < de) || (loja && !z.uuid().safeParse(loja).success) || (status && !Object.hasOwn(dataset.statuses, status))) return null;
  const c = Array.isArray(row.c) ? [...new Set(row.c.filter((key): key is string => typeof key === "string" && Object.hasOwn(dataset.columns, key)))] : Object.keys(dataset.columns);
  if (!c.length) return null;
  return { base, de, ate, loja, status, c };
}
