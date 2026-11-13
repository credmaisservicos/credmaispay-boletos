import "server-only";
import { textPdf } from "@/lib/pdf";

type Contract = { body: string; body_sha256: string; template_version: number; status: string; accepted_at: string | null; accepted_name?: string | null };

const when = (value: string) => new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" }).format(new Date(value));

/** Contract PDF with the acceptance record (date, name, text hash) at the end. */
export function contractPdfResponse(contract: Contract, filename: string) {
  const acceptance = contract.status === "accepted" && contract.accepted_at
    ? `\n\nACEITE ELETRÔNICO\nAceito em ${when(contract.accepted_at)}${contract.accepted_name ? ` por ${contract.accepted_name}` : ""}.\nVersão do modelo: ${contract.template_version}. Código de integridade do texto (SHA-256): ${contract.body_sha256}.`
    : `\n\nSITUAÇÃO: aguardando aceite do cliente pelo link da compra.\nCódigo de integridade do texto (SHA-256): ${contract.body_sha256}.`;
  const pdf = textPdf({ title: "Termo de aceite do crediário", body: contract.body + acceptance, footer: `CredMaisPay · SHA-256 ${contract.body_sha256.slice(0, 16)}…`, layout: "contract" });
  return new Response(pdf, {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${filename}"`, "Cache-Control": "private, no-store" },
  });
}
