"use server";

import { z } from "zod";
import { isPreviewMode } from "@/lib/preview/client";
import { requireStoreCan } from "@/lib/store/context";
import { BULK_IMPORT_MAX_ROWS, IMPORT_MAX_BYTES, IMPORT_MAX_ROWS, bulkImportChunkBytes } from "@/lib/store/import-file";
import type { ImportKind } from "@/lib/store/import-file";

type Job = { unitId: string; kind: ImportKind; jobId: string };
const jobSchema = z.object({ unitId: z.string(), kind: z.enum(["customers", "products"]), jobId: z.uuid() });
const choicesSchema = z.object({ total: z.number().int().min(IMPORT_MAX_ROWS + 1).max(BULK_IMPORT_MAX_ROWS),
  mode: z.enum(["fill_missing", "overwrite"]), origin: z.enum(["json", "spreadsheet"]), confirmed: z.boolean() });
const chunkSchema = z.array(z.record(z.string(), z.union([z.string(), z.number().finite(), z.null()]))).min(1).max(IMPORT_MAX_ROWS);

async function access(input: Job) {
  const job = jobSchema.safeParse(input);
  if (!job.success) return { error: "Importação inválida." } as const;
  if (await isPreviewMode()) return { error: "Entre no painel da loja para importar." } as const;
  const context = await requireStoreCan(job.data.kind === "customers" ? "clientes_importar" : "produtos_importar");
  if (job.data.unitId !== context.storeId) return { error: "A unidade ativa mudou. Confira a unidade e tente novamente." } as const;
  return { job: job.data, client: context.client } as const;
}

export async function startBulkImport(input: Job, options: unknown) {
  const authorized = await access(input);
  if (authorized.error) return { error: authorized.error };
  const selected = choicesSchema.safeParse(options);
  if (!selected.success) return { error: "Confira as opções e use um arquivo com 501 a 20.000 linhas." };
  const { confirmed, total, mode, origin } = selected.data;
  const { job, client } = authorized;
  if (job.kind === "customers" && !confirmed) return { error: "Confirme a base legal para tratar estes dados." };
  const { data, error } = await client.rpc("start_store_bulk_import", { p_job_id: job.jobId, p_kind: job.kind,
    p_origin: origin, p_mode: mode, p_total_rows: total, p_basis_confirmed: job.kind === "customers" && confirmed });
  return error || data !== job.jobId ? { error: "A importação não foi iniciada. Tente novamente." } : { data };
}

export async function appendBulkImport(input: Job, offset: number, uploaded: unknown) {
  const authorized = await access(input);
  if (authorized.error) return { error: authorized.error };
  const rows = chunkSchema.safeParse(uploaded);
  if (!Number.isInteger(offset) || offset < 0 || !rows.success || offset + rows.data.length > BULK_IMPORT_MAX_ROWS || bulkImportChunkBytes(rows.data) > IMPORT_MAX_BYTES) {
    return { error: "Parte do arquivo inválida ou acima do limite." };
  }
  const { data, error } = await authorized.client.rpc("append_store_bulk_import", { p_job_id: authorized.job.jobId, p_offset: offset, p_rows: rows.data });
  return error || typeof data !== "number" || data < offset + rows.data.length || data > BULK_IMPORT_MAX_ROWS
    ? { error: "Não foi possível confirmar esta parte. Tente novamente com o mesmo arquivo." } : { data };
}

export async function prepareBulkImport(input: Job) {
  const authorized = await access(input);
  if (authorized.error) return { error: authorized.error };
  const { error } = await authorized.client.rpc("prepare_store_bulk_import", { p_job_id: authorized.job.jobId });
  return error ? { error: "A prévia não foi preparada. Tente novamente com o mesmo arquivo." } : { data: authorized.job.jobId };
}

export async function queueBulkImport(input: Job) {
  const authorized = await access(input);
  if (authorized.error) return { error: authorized.error };
  const { error } = await authorized.client.rpc("queue_store_bulk_import", { p_job_id: authorized.job.jobId });
  if (error) return { error: error.code === "42501" ? "Confira suas permissões e a verificação em duas etapas antes de confirmar a importação."
    : "Não foi possível colocar o lote na fila. Atualize a página antes de tentar novamente." };
  return { data: authorized.job.jobId };
}
