import { z } from "zod";
import { getAccessContext } from "@/lib/auth/access";
import { storeTermsEvidencePdf } from "@/lib/contracts/pdf";
import { readStoreTermsPdfCopy, storeTermsEvidenceSchema } from "@/lib/contracts/store-terms-pdf-copy";
import { operatorCan } from "@/lib/operator/permissions";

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
  if (z.object({ pdf_pending: z.literal(true) }).safeParse(data).success) {
    return new Response("A cópia do contrato está sendo preparada. Tente novamente em instantes.", { status: 503, headers });
  }
  const copy = z.object({ pdf_base64: z.string(), pdf_sha256: z.string() }).safeParse(data);
  const evidence = storeTermsEvidenceSchema.safeParse(data);
  const pdf = copy.success ? readStoreTermsPdfCopy(copy.data.pdf_base64, copy.data.pdf_sha256)
    : evidence.success ? storeTermsEvidencePdf(evidence.data) : null;
  if (!pdf) return new Response("Não foi possível conferir a integridade do contrato.", { status: 503, headers });
  const body = new ArrayBuffer(pdf.bytes.byteLength);
  new Uint8Array(body).set(pdf.bytes);
  return new Response(body, { headers: { ...headers, "Content-Type": "application/pdf", "X-Contract-PDF-SHA256": pdf.sha256,
    "Content-Disposition": `attachment; filename="contrato-loja-${id.data}.pdf"` } });
}
