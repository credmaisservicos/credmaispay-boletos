import { getPublicSupabaseConfig, serverFetch } from "@/lib/supabase/env";
import { contractPdfResponse } from "@/lib/contracts/pdf";

/** Customer downloads the contract from the portal link (token checked by the database). */
export async function GET(_request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const config = getPublicSupabaseConfig();
  if (!config || !/^[A-Za-z0-9_-]{43}$/.test(token)) return new Response("Link inválido.", { status: 404 });
  const response = await serverFetch(`${config.url}/rest/v1/rpc/portal_contract`, {
    method: "POST", cache: "no-store",
    headers: { apikey: config.publishableKey, Authorization: `Bearer ${config.publishableKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ p_token: token }),
  });
  const contract = response.ok ? await response.json() as { body: string; sha256: string; version: number; status: string; accepted_at: string | null } | null : null;
  if (!contract) return new Response("Contrato não encontrado.", { status: 404 });
  return contractPdfResponse({ body: contract.body, body_sha256: contract.sha256, template_version: contract.version, status: contract.status, accepted_at: contract.accepted_at }, "contrato-credmaispay.pdf");
}
