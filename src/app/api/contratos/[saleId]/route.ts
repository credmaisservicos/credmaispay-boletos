import { getAccessContext } from "@/lib/auth/access";
import { contractPdfResponse, loadAcceptedContractPdf } from "@/lib/contracts/pdf";

/** Contract PDF for the store of the sale or an operator (RLS on sale_contracts proves access). */
export async function GET(_request: Request, { params }: { params: Promise<{ saleId: string }> }) {
  const { saleId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(saleId)) return new Response("Contrato não encontrado.", { status: 404 });
  const context = await getAccessContext();
  if (!context?.membership?.active) return new Response("Acesso necessário.", { status: 401 });
  const { data: contract } = await context.client.from("sale_contracts").select("body, body_sha256, template_version, status, accepted_at, accepted_name, accepted_pdf_sha256, accepted_pdf_path").eq("sale_id", saleId).maybeSingle();
  if (!contract) return new Response("Contrato não encontrado.", { status: 404 });
  const { error: auditError } = await context.client.rpc("audit_sale_contract_access", { p_sale_id: saleId });
  if (auditError) return new Response("Não foi possível registrar o acesso ao contrato.", { status: auditError.code === "P0002" || auditError.code === "42501" ? 404 : 503 });
  const pdf = contract.accepted_pdf_path ? await loadAcceptedContractPdf(contract.accepted_pdf_path) : undefined;
  return contractPdfResponse(contract, `contrato-${saleId.slice(0, 8)}.pdf`, pdf ?? undefined);
}
