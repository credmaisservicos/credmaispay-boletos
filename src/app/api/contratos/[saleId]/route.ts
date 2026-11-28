import { getAccessContext } from "@/lib/auth/access";
import { contractPdfResponse, loadAcceptedContractPdfBySale } from "@/lib/contracts/pdf";
import type { AuditedSaleContract } from "@/lib/contracts/template";

/** Serve the immutable PDF after the database authorizes and audits this sale. */
export async function GET(_request: Request, { params }: { params: Promise<{ saleId: string }> }) {
  const { saleId } = await params;
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(saleId)) return new Response("Contrato não encontrado.", { status: 404 });
  const context = await getAccessContext();
  if (!context?.membership?.active) return new Response("Acesso necessário.", { status: 401 });
  const { data: contract, error } = await context.client.rpc("read_audited_sale_contract", { p_sale_id: saleId }).maybeSingle<AuditedSaleContract>();
  if (error) {
    if (error.code === "P0002" || error.code === "42501") return new Response("Contrato não encontrado.", { status: 404 });
    return new Response("Não foi possível registrar o acesso ao contrato.", { status: 503 });
  }
  if (!contract) return new Response("Contrato não encontrado.", { status: 404 });
  const pdf = contract.accepted_pdf_sha256 ? await loadAcceptedContractPdfBySale(saleId) : undefined;
  return contractPdfResponse(contract, `contrato-${saleId.slice(0, 8)}.pdf`, pdf ?? undefined);
}
