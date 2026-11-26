import { z } from "zod";
import { getAccessContext } from "@/lib/auth/access";
import { storeTermsEvidencePdf } from "@/lib/contracts/pdf";
import { operatorCan } from "@/lib/operator/permissions";

const evidenceSchema = z.object({ document_version: z.string(), document_sha256: z.string(), rendered_body: z.string(), rendered_sha256: z.string(),
  commercial_annex: z.string(), commercial_annex_sha256: z.string(), accepted_at: z.string(), representative_name: z.string(),
  representative_cpf_masked: z.string(), representative_role: z.string(), authority_declaration: z.string(), ip: z.string(), aal: z.string() });

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = z.uuid().safeParse((await params).id);
  const headers = { "Cache-Control": "private, no-store" };
  const notFound = () => new Response("Aceite não encontrado.", { status: 404, headers });
  if (!id.success) return notFound();
  const access = await getAccessContext();
  if (!access?.membership?.active) return new Response("Acesso necessário.", { status: 401, headers });
  if (access.membership.role === "operator") {
    if (!operatorCan(access.membership.operator_role, "admin")) return notFound();
  } else if (access.membership.role !== "store_admin" || !access.membership.store_id
    || new URL(request.url).searchParams.get("unidade") !== access.membership.store_id) return notFound();

  const { data, error } = await access.client.rpc("store_terms_evidence_for_pdf", { p_id: id.data });
  if (error) return new Response("Não foi possível registrar o acesso ao contrato.", { status: 503, headers });
  if (!data) return notFound();
  const evidence = evidenceSchema.safeParse(data);
  const pdf = evidence.success ? storeTermsEvidencePdf(evidence.data) : null;
  if (!pdf) return new Response("Não foi possível conferir a integridade do contrato.", { status: 503, headers });
  const body = new ArrayBuffer(pdf.bytes.byteLength);
  new Uint8Array(body).set(pdf.bytes);
  return new Response(body, { headers: { ...headers, "Content-Type": "application/pdf", "X-Contract-PDF-SHA256": pdf.sha256,
    "Content-Disposition": `attachment; filename="contrato-loja-${id.data}.pdf"` } });
}
