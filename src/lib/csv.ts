import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

export const csvMoney = (cents: number | string | null | undefined) => (Number(cents ?? 0) / 100).toFixed(2).replace(".", ",");
export const csvDateTime = (value: string | null | undefined) => value ? new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" }).format(new Date(value)) : "";
export const csvDay = (value: string | null | undefined) => value ? value.slice(0, 10).split("-").reverse().join("/") : "";

// Semicolon-separated (Excel in pt-BR); formula-looking values are prefixed so spreadsheets keep them as text.
const cell = (value: unknown) => {
  const text = value == null ? "" : String(value);
  const safe = /^[\s\u0000-\u001f]*[=+\-@]|^[\t\r]/.test(text) ? `'${text}` : text;
  return /[;"\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

/** UTF-8 CSV download (with BOM so Excel shows accents). */
export function csvResponse(filename: string, header: string[], rows: unknown[][]) {
  const body = "﻿" + [header, ...rows].map((line) => line.map(cell).join(";")).join("\r\n");
  return new Response(body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}

/** Record the export before returning data. Search terms and document references stay out of the audit. */
export async function auditDataExport(client: SupabaseClient, request: Request, scope: string, count: number, fullDocument = false) {
  const url = new URL(request.url);
  const filters = Array.from(new Set(url.searchParams.keys())).filter(key => /^[a-z_]{1,30}$/.test(key)).sort().slice(0, 100);
  const store = url.searchParams.get("loja");
  const period = Object.fromEntries([...url.searchParams].filter(([key, value]) =>
    ["de", "ate", "dia", "mes", "o_de", "o_ate", "i_de", "i_ate"].includes(key) && /^\d{4}-\d{2}(-\d{2})?$/.test(value)));
  try {
    const { data, error } = await client.rpc("record_data_export", { p_scope: scope, p_filters: filters, p_row_count: count,
      p_full_document: fullDocument, p_period: period, p_operator_store: store && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(store) ? store : null });
    if (!error && data === true) return null;
    if (error?.code === "42501" || error?.code === "28000") return new Response("Acesso negado.", { status: 403, headers: { "Cache-Control": "no-store" } });
  } catch { /* A download requires a confirmed audit record. */ }
  return new Response("Não foi possível registrar a exportação. Tente novamente.", { status: 503, headers: { "Cache-Control": "no-store" } });
}

export async function auditedCsvResponse(client: SupabaseClient, request: Request, scope: string, filename: string, header: string[], rows: unknown[][]) {
  const url = new URL(request.url);
  const fullDocument = header.includes("CPF") && url.searchParams.get("cpf_completo") === "1";
  if (fullDocument) {
    const { requireFreshMfa } = await import("@/lib/auth/step-up");
    await requireFreshMfa(client, `${url.pathname}${url.search}`);
  }
  const auditError = await auditDataExport(client, request, scope, rows.length, fullDocument);
  if (auditError) return auditError;
  return csvResponse(filename, header, fullDocument || !header.includes("CPF") ? rows : rows.map(row => row.map((value, index) => {
    if (header[index] !== "CPF") return value;
    if (typeof value === "string" && /^\*\*\*\.\*\*\*\.\*\*\*-\d{2}$/.test(value)) return value;
    const digits = typeof value === "string" ? value.replace(/\D/g, "") : "";
    return digits.length === 11 ? `***.***.***-${digits.slice(-2)}` : "";
  })));
}
