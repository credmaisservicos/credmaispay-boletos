"use client";

import { useState } from "react";
import { Eye, EyeOff } from "lucide-react";

/**
 * Opens the document inside the page only on request (each opening is audited by the document route).
 * Images render inline; PDFs in an embedded viewer, with the new-tab link as fallback.
 */
export function DocumentPreview({ id, mime }: { id: string; mime: string }) {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" className="table-link !text-[11px]" onClick={() => setOpen((value) => !value)} aria-expanded={open}>
      {open ? <><EyeOff size={12} className="mr-1 inline" />Fechar</> : <><Eye size={12} className="mr-1 inline" />Ver aqui</>}
    </button>
    {open && <div className="document-preview">
      {mime.startsWith("image/")
        // eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL behind an audited redirect.
        ? <img src={`/api/documentos/${id}`} alt="Pré-visualização do documento" />
        : <object data={`/api/documentos/${id}`} type="application/pdf" aria-label="Pré-visualização do PDF"><a className="table-link action-control" href={`/api/documentos/${id}`} target="_blank" rel="noreferrer">Abrir PDF em nova aba</a></object>}
    </div>}
  </>;
}
