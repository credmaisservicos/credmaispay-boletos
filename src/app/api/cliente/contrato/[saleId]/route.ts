import { contractPdfResponse, loadAcceptedContractPdf } from "@/lib/contracts/pdf";
import { customerRpc, customerToken } from "@/lib/customer/session";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

/** Contract PDF of one of the customer's purchases (session checked by the database). */
export async function GET(request: Request, { params }: { params: Promise<{ saleId: string }> }) {
  const { saleId } = await params;
  const token = await customerToken();
  const backendURL = process.env.GO_BACKEND_INTERNAL_URL?.trim();
  if (backendURL && token) {
    try {
      const base = new URL(backendURL);
      if (["http:", "https:"].includes(base.protocol) && !base.username && !base.password && !base.search && !base.hash) {
        const target = new URL(`/api/cliente/contrato/${encodeURIComponent(saleId)}`, base);
        const result = await fetch(target, { headers: { authorization: `Bearer ${token}` }, cache: "no-store", redirect: "manual", signal: AbortSignal.timeout(5_000) });
        const contentType = result.headers.get("content-type") ?? "";
        const body = await result.arrayBuffer();
        const pdf = result.status === 200 && contentType.toLowerCase().startsWith("application/pdf") && new TextDecoder().decode(new Uint8Array(body).slice(0, 5)) === "%PDF-";
        const denied = [401, 404, 500].includes(result.status) && contentType.toLowerCase().startsWith("text/plain");
        if (pdf || denied) {
          const headers = new Headers();
          for (const name of ["content-type", "content-disposition", "cache-control", "x-contract-pdf-sha256"]) { const value = result.headers.get(name); if (value) headers.set(name, value); }
          return new Response(body, { status: result.status, headers });
        }
      }
    } catch {
      // Keep the current Next contract reader available while Go is being rolled out.
    }
  }
  if (!token || !/^[0-9a-f-]{36}$/i.test(saleId)) return new Response("Entre no app para baixar o contrato.", { status: 401 });
  const contract = await customerRpc<{ body: string; sha256: string; version: number; status: string; accepted_at: string | null; accepted_name: string | null; accepted_pdf_sha256: string | null; accepted_pdf_path: string | null }>("customer_contract", { p_token: token, p_sale_id: saleId });
  if (!contract) return new Response("Contrato não encontrado.", { status: 404 });
  const admin = createSupabaseAdminClient();
  if (!admin) return new Response("Serviço indisponível.", { status: 503 });
  const { error: auditError } = await admin.rpc("audit_customer_contract_access", { p_token: token, p_sale_id: saleId, p_channel: "customer_session" });
  if (auditError) return new Response("Não foi possível registrar o acesso ao contrato.", { status: auditError.code === "P0002" ? 404 : 503 });
  const pdf = contract.accepted_pdf_path ? await loadAcceptedContractPdf(contract.accepted_pdf_path) : undefined;
  return contractPdfResponse({ body: contract.body, body_sha256: contract.sha256, template_version: contract.version, status: contract.status, accepted_at: contract.accepted_at, accepted_name: contract.accepted_name, accepted_pdf_sha256: contract.accepted_pdf_sha256 }, "contrato-credmaispay.pdf", pdf ?? undefined);
}
