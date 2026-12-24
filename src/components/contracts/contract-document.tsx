import type { ReactNode } from "react";
import { Download, FileText } from "lucide-react";
import { SensitiveText } from "@/app/cliente/(app)/sensitive-text";

/** Presents the saved text without rewriting the document the customer signs. */
export function ContractDocument({ body, pdfHref, accepted = false, listen }: { body: string; pdfHref: string; accepted?: boolean; /** Extra action shown beside the PDF (the app's "Ouvir"). */ listen?: ReactNode }) {
  return <section className="acc-document" aria-label="Documento do contrato">
    <details>
      <summary><FileText size={19} aria-hidden /><span>{accepted ? "Ler o contrato aceito" : "Ler o termo completo"}{!accepted && <small>Confira todas as cláusulas antes de aceitar</small>}</span></summary>
      <div className="acc-document-body">
        {body.replace(/\r\n/g, "\n").split(/\n{2,}/).map((block, index) => {
          const [first, ...rest] = block.split("\n");
          return /^\d+\.\s+[^a-z]+$/.test(first) && rest.length
            ? <section key={index}><h3>{first}</h3><p><SensitiveText>{rest.join("\n")}</SensitiveText></p></section>
            : <p key={index}><SensitiveText>{block}</SensitiveText></p>;
        })}
      </div>
    </details>
    <div className="acc-doc-actions">
      <a className="acc-download" href={pdfHref}><Download size={18} aria-hidden /> {accepted ? "Baixar contrato em PDF" : "Baixar termo em PDF"}</a>
      {listen}
    </div>
  </section>;
}
