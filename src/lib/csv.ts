import "server-only";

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
