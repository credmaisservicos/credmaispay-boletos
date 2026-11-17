import "server-only";
import { createHash } from "node:crypto";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { textPdf } from "@/lib/pdf";
import { logger } from "@/lib/logger";

type Contract = { body: string; body_sha256: string; template_version: number; status: string; accepted_at: string | null; accepted_name?: string | null; accepted_pdf_sha256?: string | null };

const when = (value: string) => new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" }).format(new Date(value));

/** Best-effort removal for an uploaded PDF whose acceptance transaction did not commit. */
export async function discardContractPdf(remove: () => Promise<{ error: unknown }>) {
  try {
    const { error } = await remove();
    if (error) logger.warn({}, "Could not remove unused contract PDF");
  } catch {
    logger.warn({}, "Could not remove unused contract PDF");
  }
}

function renderContractPdf(contract: Contract) {
  const acceptance = contract.status === "accepted" && contract.accepted_at
    ? `\n\nACEITE ELETRÔNICO\nAceito em ${when(contract.accepted_at)}${contract.accepted_name ? ` por ${contract.accepted_name}` : ""}.\nVersão do modelo: ${contract.template_version}. Código de integridade do texto (SHA-256): ${contract.body_sha256}.`
    : `\n\nSITUAÇÃO: aguardando aceite do cliente pelo link da compra.\nCódigo de integridade do texto (SHA-256): ${contract.body_sha256}.`;
  return textPdf({ title: "Termo de aceite do crediário", body: contract.body + acceptance, footer: `CredMaisPay · SHA-256 ${contract.body_sha256.slice(0, 16)}…`, layout: "contract" });
}

/** Load the immutable PDF from the private bucket; callers authorize the linked contract first. */
export async function loadAcceptedContractPdf(path: string) {
  const admin = createSupabaseAdminClient();
  if (!admin) return null;
  const { data, error } = await admin.storage.from("sale-contracts").download(path);
  return error || !data ? null : new Uint8Array(await data.arrayBuffer());
}

/** Return the original accepted bytes only when their digest matches the immutable database record. */
export function contractPdfResponse(contract: Contract, filename: string, acceptedPdfBytes?: Uint8Array) {
  if (contract.status === "accepted" && contract.accepted_pdf_sha256 && !acceptedPdfBytes) {
    return new Response("Não foi possível localizar o PDF original do contrato.", { status: 500, headers: { "Cache-Control": "private, no-store" } });
  }
  const pdf = acceptedPdfBytes ?? renderContractPdf(contract);
  const digest = createHash("sha256").update(pdf).digest("hex");
  if (contract.status === "accepted" && contract.accepted_pdf_sha256 && digest !== contract.accepted_pdf_sha256) {
    return new Response("Não foi possível conferir a integridade do contrato.", { status: 500, headers: { "Cache-Control": "private, no-store" } });
  }
  const body = new ArrayBuffer(pdf.byteLength);
  new Uint8Array(body).set(pdf);
  return new Response(body, {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${filename}"`, "Cache-Control": "private, no-store", "X-Contract-PDF-SHA256": digest },
  });
}
