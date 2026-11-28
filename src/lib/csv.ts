import "server-only";
import { mkdtemp, open, rm } from "node:fs/promises";
import { platform, tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import type { SupabaseClient } from "@supabase/supabase-js";
import { logger } from "@/lib/logger";

export const csvMoney = (cents: number | string | null | undefined) => (Number(cents ?? 0) / 100).toFixed(2).replace(".", ",");
export const csvDateTime = (value: string | null | undefined) => value ? new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" }).format(new Date(value)) : "";
export const csvDay = (value: string | null | undefined) => value ? value.slice(0, 10).split("-").reverse().join("/") : "";

// Semicolon-separated (Excel in pt-BR); formula-looking values are prefixed so spreadsheets keep them as text.
const cell = (value: unknown) => {
  const text = value == null ? "" : String(value);
  const safe = /^[\s\u0000-\u001f]*[=+\-@]|^[\t\r]/.test(text) ? `'${text}` : text;
  return /[;"\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

const csvLine = (line: unknown[]) => line.map(cell).join(";");
const csvHeaders = (filename: string) => ({
  "Content-Type": "text/csv; charset=utf-8",
  "Content-Disposition": 'attachment; filename="' + filename + '"',
  "Cache-Control": "no-store",
});

/** UTF-8 CSV download (with BOM so Excel shows accents). */
export function csvResponse(filename: string, header: string[], rows: unknown[][]) {
  return new Response("\uFEFF" + [header, ...rows].map(csvLine).join("\r\n"), { headers: csvHeaders(filename) });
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

async function exportFullDocument(client: SupabaseClient, request: Request, header: string[]) {
  const url = new URL(request.url);
  const fullDocument = header.includes("CPF") && url.searchParams.get("cpf_completo") === "1";
  if (fullDocument) {
    const { requireFreshMfa } = await import("@/lib/auth/step-up");
    await requireFreshMfa(client, url.pathname + url.search);
  }
  return fullDocument;
}

function exportRows(header: string[], rows: unknown[][], fullDocument: boolean) {
  return fullDocument || !header.includes("CPF") ? rows : rows.map(row => row.map((value, index) => {
    if (header[index] !== "CPF") return value;
    if (typeof value === "string" && /^\*\*\*\.\*\*\*\.\*\*\*-\d{2}$/.test(value)) return value;
    const digits = typeof value === "string" ? value.replace(/\D/g, "") : "";
    return digits.length === 11 ? "***.***.***-" + digits.slice(-2) : "";
  }));
}

export async function auditedCsvResponse(client: SupabaseClient, request: Request, scope: string, filename: string, header: string[], rows: unknown[][]) {
  const fullDocument = await exportFullDocument(client, request, header);
  const auditError = await auditDataExport(client, request, scope, rows.length, fullDocument);
  return auditError ?? csvResponse(filename, header, exportRows(header, rows, fullDocument));
}

/** Stage bounded CSV batches before auditing the exact count and streaming the file. */
export async function auditedCsvBatchResponse(client: SupabaseClient, request: Request, scope: string, filename: string,
  header: string[], batches: AsyncIterable<unknown[][]>) {
  const fullDocument = await exportFullDocument(client, request, header);
  const directory = await mkdtemp(join(tmpdir(), "credmais-csv-"));
  const path = join(directory, "export.csv");
  let handle: Awaited<ReturnType<typeof open>> | undefined;
  let streamOwnsFile = false;
  let directoryRemoved = false;
  const removeTemporaryFile = async () => {
    if (directoryRemoved) return;
    await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 40 });
    directoryRemoved = true;
  };

  try {
    handle = await open(path, "wx+", 0o600);
    // On the production Linux host the open descriptor keeps the file available without a path.
    if (platform() !== "win32") await removeTemporaryFile();
    await handle.writeFile("\uFEFF" + csvLine(header));
    let count = 0;
    for await (const batch of batches) {
      request.signal.throwIfAborted();
      if (batch.length) {
        await handle.writeFile("\r\n" + exportRows(header, batch, fullDocument).map(csvLine).join("\r\n"));
        count += batch.length;
      }
    }
    request.signal.throwIfAborted();
    const auditError = await auditDataExport(client, request, scope, count, fullDocument);
    if (auditError) return auditError;
    request.signal.throwIfAborted();
    const stream = handle.createReadStream({ start: 0, signal: request.signal });
    stream.once("close", () => { void removeTemporaryFile().catch(() => logger.warn({}, "CSV export cleanup failed")); });
    const body = Readable.toWeb(stream) as ReadableStream<Uint8Array>;
    const response = new Response(body, { headers: csvHeaders(filename) });
    streamOwnsFile = true;
    return response;
  } finally {
    if (!streamOwnsFile) {
      try { await handle?.close(); }
      finally { await removeTemporaryFile(); }
    }
  }
}
