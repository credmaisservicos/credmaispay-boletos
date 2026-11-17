import { contractPdfResponse, loadAcceptedContractPdf } from "@/lib/contracts/pdf";
import { customerRpc, customerToken } from "@/lib/customer/session";

/** Contract PDF of one of the customer's purchases (session checked by the database). */
export async function GET(_request: Request, { params }: { params: Promise<{ saleId: string }> }) {
  const { saleId } = await params;
  const token = await customerToken();
  if (!token || !/^[0-9a-f-]{36}$/i.test(saleId)) return new Response("Entre no app para baixar o contrato.", { status: 401 });
  const contract = await customerRpc<{ body: string; sha256: string; version: number; status: string; accepted_at: string | null; accepted_name: string | null; accepted_pdf_sha256: string | null; accepted_pdf_path: string | null }>("customer_contract", { p_token: token, p_sale_id: saleId });
  if (!contract) return new Response("Contrato não encontrado.", { status: 404 });
  const pdf = contract.accepted_pdf_path ? await loadAcceptedContractPdf(contract.accepted_pdf_path) : undefined;
  return contractPdfResponse({ body: contract.body, body_sha256: contract.sha256, template_version: contract.version, status: contract.status, accepted_at: contract.accepted_at, accepted_name: contract.accepted_name, accepted_pdf_sha256: contract.accepted_pdf_sha256 }, "contrato-credmaispay.pdf", pdf ?? undefined);
}
