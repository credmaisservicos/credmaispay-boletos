import { z } from "zod";
import { getAccessContext } from "@/lib/auth/access";
import { csvDateTime, csvResponse } from "@/lib/csv";
import { operatorCan } from "@/lib/operator/permissions";
import { isPreviewMode } from "@/lib/preview/client";

const accepted = z.array(z.object({
  acceptance_id: z.uuid(), store_id: z.uuid(), store_name: z.string(),
  document_kind: z.enum(["credenciamento", "adesao_unidade"]), document_version: z.string(), accepted_at: z.string(),
  document_sha256: z.string(), rendered_sha256: z.string(), commercial_annex_sha256: z.string(),
}));
const headers = { "Cache-Control": "no-store" };

export async function GET(request: Request) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator" ||
    !operatorCan(context.membership.operator_role, "admin") || await isPreviewMode()) {
    return new Response("Acesso negado.", { status: 403, headers });
  }
  const publication = z.uuid().safeParse(new URL(request.url).searchParams.get("versao"));
  if (!publication.success) return new Response("Selecione uma versão publicada.", { status: 400, headers });
  const { data, error } = await context.client.rpc("export_store_terms_acceptances", { p_publication_id: publication.data });
  if (!error && data === null) return new Response("Versão publicada não encontrada.", { status: 404, headers });
  const parsed = accepted.safeParse(data);
  if (error || !parsed.success) return new Response("Não foi possível registrar e gerar o relatório.", { status: 503, headers });
  return csvResponse("aceites-contratos-loja.csv",
    ["Unidade", "ID da unidade", "Documento", "Versão", "Aceito em", "ID do aceite", "SHA-256 do modelo", "SHA-256 do texto", "SHA-256 do Anexo I"],
    parsed.data.map(row => [row.store_name, row.store_id,
      row.document_kind === "credenciamento" ? "Contrato de Credenciamento" : "Termo de Adesão",
      row.document_version, csvDateTime(row.accepted_at), row.acceptance_id, row.document_sha256, row.rendered_sha256, row.commercial_annex_sha256]));
}
