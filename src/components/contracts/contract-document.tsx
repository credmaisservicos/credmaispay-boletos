import { Download, FileText } from "lucide-react";
import { SensitiveText } from "@/app/cliente/(app)/sensitive-text";

/** Presents the saved text without rewriting the document the customer signs. */
export function ContractDocument({ body, pdfHref }: { body: string; pdfHref: string }) {
  return <section className="acc-document" aria-label="Documento do contrato">
    <details>
      <summary><FileText size={19} aria-hidden /><span>Ler o termo completo<small>Confira todas as cláusulas antes de aceitar</small></span></summary>
      <div className="acc-document-body">
        {body.replace(/\r\n/g, "\n").split(/\n{2,}/).map((block, index) => {
          const [first, ...rest] = block.split("\n");
          return /^\d+\.\s+[^a-z]+$/.test(first) && rest.length
            ? <section key={index}><h3>{first}</h3><p><SensitiveText>{rest.join("\n")}</SensitiveText></p></section>
            : <p key={index}><SensitiveText>{block}</SensitiveText></p>;
        })}
      </div>
    </details>
    <a className="acc-download" href={pdfHref}><Download size={18} aria-hidden /> Baixar termo em PDF</a>
  </section>;
}
