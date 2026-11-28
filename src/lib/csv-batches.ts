import "server-only";
import { mkdtemp, open, rm } from "node:fs/promises";
import { platform, tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import type { SupabaseClient } from "@supabase/supabase-js";
import { auditDataExport, csvHeaders, csvLine, exportFullDocument, exportRows } from "@/lib/csv";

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
    stream.once("close", () => { void removeTemporaryFile().catch(() => console.warn("CSV export cleanup failed")); });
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
