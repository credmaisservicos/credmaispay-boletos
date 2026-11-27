import { z } from "zod";
import { csvResponse } from "@/lib/csv";
import { isPreviewMode } from "@/lib/preview/client";
import { requireStore } from "@/lib/store/context";
import { describeImportError } from "@/lib/store/import-errors";

function unavailable(message: string, status: number) {
  return new Response(message, { status, headers: { "Cache-Control": "no-store" } });
}

const errors = z.array(z.object({ row_number: z.number().int(), source_line: z.number().int().nullable(), error_codes: z.array(z.string()) }));

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const [{ client }, { id }, preview] = await Promise.all([requireStore(), params, isPreviewMode()]);
  const job = z.uuid().safeParse(id);
  if (!job.success || preview) return unavailable("Lote indisponível.", 404);
  const { data, error } = await client.rpc("export_store_import_error_report", { p_job_id: job.data });
  if (error?.code === "42501") return unavailable("Lote indisponível.", 404);
  if (error?.code === "P0D05") return unavailable("O relatório de erros expirou. Gere uma nova prévia.", 410);
  const parsed = errors.safeParse(data);
  if (error || !parsed.success) return unavailable("Não foi possível gerar a planilha de erros.", 503);
  return csvResponse("erros-importacao.csv", ["Linha do lote", "Linha de origem", "Código", "Motivo"],
    parsed.data.map(row => [row.row_number, row.source_line, row.error_codes.join(", "), row.error_codes.map(describeImportError).join(" ")]));
}
