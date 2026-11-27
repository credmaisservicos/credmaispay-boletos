"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { isPreviewMode } from "@/lib/preview/client";
import { requireStoreCan } from "@/lib/store/context";
import type { Json, Tables } from "@/lib/supabase/database.types";

const pageSize = 25;
const modeSchema = z.enum(["fill_missing", "overwrite"]);
const originSchema = z.enum(["spreadsheet", "json"]);
const batchSchema = z.array(z.record(z.string(), z.union([z.string(), z.number().finite(), z.null()]))).min(1).max(500);
const resultSchema = z.object({ created: z.number(), updated: z.number(), skipped: z.number(), rejected: z.number() });

type ImportRow = Pick<Tables<"import_rows">, "row_number" | "fields" | "normalized_fields" | "proposed_action" | "error_codes">;
type Result = z.infer<typeof resultSchema>;
type Preview = { jobId: string; total: number; rejected: number; rows: ImportRow[]; nextAfter: number | null };
type ActionResult<T> = { data: T; error?: never } | { data?: never; error: string };

async function access(unitId: string) {
  const [context, preview] = await Promise.all([requireStoreCan("clientes_importar"), isPreviewMode()]);
  if (preview) return { error: "Entre no painel da loja para importar clientes." } as const;
  if (unitId !== context.storeId) return { error: "A unidade ativa mudou. Selecione a planilha novamente." } as const;
  return { context };
}

async function readPreview(context: Awaited<ReturnType<typeof requireStoreCan>>, jobId: string, after: number): Promise<ActionResult<Preview>> {
  const { client, storeId, user } = context;
  const [job, rows] = await Promise.all([
    client.from("import_jobs").select("total_rows, rejected_rows, status").eq("id", jobId).eq("store_id", storeId)
      .eq("kind", "customers").eq("created_by", user.id).maybeSingle(),
    client.from("import_rows").select("row_number, fields, normalized_fields, proposed_action, error_codes, import_jobs!inner(kind, created_by)")
      .eq("store_id", storeId).eq("job_id", jobId).eq("import_jobs.kind", "customers").eq("import_jobs.created_by", user.id)
      .gt("row_number", after).order("row_number").limit(pageSize + 1),
  ]);
  if (job.error || rows.error || !job.data || (!rows.data?.length && after < job.data.total_rows)) return { error: "A prévia está indisponível. Gere uma nova prévia." };
  const page: ImportRow[] = rows.data?.slice(0, pageSize) ?? [];
  return { data: { jobId, total: job.data.total_rows, rejected: job.data.rejected_rows, rows: page,
    nextAfter: (rows.data?.length ?? 0) > pageSize ? page[page.length - 1].row_number : null } };
}

export async function previewCustomerImport(unitId: string, uploaded: unknown, mode: string, basisConfirmed: boolean, origin = "spreadsheet"): Promise<ActionResult<Preview>> {
  const authorized = await access(unitId);
  if (authorized.error) return { error: authorized.error };
  if (basisConfirmed !== true) return { error: "Confirme a base legal antes de gerar a prévia." };
  const rows = batchSchema.safeParse(uploaded);
  const selected = modeSchema.safeParse(mode);
  const source = originSchema.safeParse(origin);
  if (!rows.success || !selected.success || !source.success || new TextEncoder().encode(JSON.stringify(rows.data)).byteLength > 262_144) {
    return { error: "Selecione um arquivo válido com até 500 linhas e 256 KB." };
  }
  const { data, error } = await authorized.context.client.rpc("preview_store_customer_import", {
    p_rows: rows.data as Json, p_basis_confirmed: true, p_mode: selected.data, p_origin: source.data,
  });
  if (error || !data) return { error: "Não foi possível gerar a prévia. Confira os dados e tente novamente." };
  return readPreview(authorized.context, data, 0);
}

export async function readCustomerImportPreview(unitId: string, jobId: string, after: number): Promise<ActionResult<Preview>> {
  const authorized = await access(unitId);
  if (authorized.error) return { error: authorized.error };
  if (!z.uuid().safeParse(jobId).success || !Number.isInteger(after) || after < 0 || after >= 500) return { error: "Página do lote inválida." };
  return readPreview(authorized.context, jobId, after);
}

export async function applyCustomerImport(unitId: string, jobId: string): Promise<ActionResult<Result>> {
  const authorized = await access(unitId);
  if (authorized.error) return { error: authorized.error };
  if (!z.uuid().safeParse(jobId).success) return { error: "Lote inválido." };
  const { data, error } = await authorized.context.client.rpc("apply_store_customer_import", { p_job_id: jobId });
  if (error) return { error: ["P0D05", "23505", "55001"].includes(error.code) ? "A prévia expirou ou algum cadastro mudou. Gere outra prévia para continuar." : "Não foi possível aplicar este lote." };
  const result = resultSchema.safeParse(data);
  if (!result.success) return { error: "Não foi possível confirmar o resultado. Consulte o lote antes de tentar de novo." };
  revalidatePath("/loja/clientes");
  return { data: result.data };
}
