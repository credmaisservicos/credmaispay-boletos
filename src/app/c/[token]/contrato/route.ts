import { contractPdfResponse, loadAcceptedContractPdf } from "@/lib/contracts/pdf";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

/** Customer downloads the original accepted PDF after the portal token is checked by the database. */
export async function GET(_request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return new Response("Link inválido.", { status: 404 });
  const admin = createSupabaseAdminClient();
  if (!admin) return new Response("Serviço indisponível.", { status: 503 });
  const { data, error } = await admin.rpc("portal_contract", { p_token: token });
  const contract = !error && data ? data as { sale_id: string; body: string; sha256: string; version: number; status: string; accepted_at: string | null; accepted_name: string | null; accepted_pdf_sha256: string | null; accepted_pdf_path: string | null } : null;
  if (!contract) return new Response("Contrato não encontrado.", { status: 404 });
  const { error: auditError } = await admin.rpc("audit_customer_contract_access", { p_token: token, p_sale_id: contract.sale_id, p_channel: "portal_link" });
  if (auditError) return new Response("Não foi possível registrar o acesso ao contrato.", { status: auditError.code === "P0002" ? 404 : 503 });
  const pdf = contract.accepted_pdf_path ? await loadAcceptedContractPdf(contract.accepted_pdf_path) : undefined;
  return contractPdfResponse({ body: contract.body, body_sha256: contract.sha256, template_version: contract.version, status: contract.status, accepted_at: contract.accepted_at, accepted_name: contract.accepted_name, accepted_pdf_sha256: contract.accepted_pdf_sha256 }, "contrato-credmaispay.pdf", pdf ?? undefined);
}
