"use client";

import { useRef, useState } from "react";
import { Eye, EyeOff } from "lucide-react";

/**
 * Opens the document inside the page only on request (each opening is audited by the document route).
 * Images render inline; PDFs in an embedded viewer, with the new-tab link as fallback.
 */
export function DocumentPreview({ id, mime }: { id: string; mime: string }) {
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const src = `/api/documentos/${id}`;
  // Native modal dialog: large preview, Esc closes, focus returns to the button.
  const toggle = (value: boolean) => { setOpen(value); if (value) dialog.current?.showModal(); else dialog.current?.close(); };
  return <>
    <button type="button" className="table-link !text-[11px]" onClick={() => toggle(true)} aria-haspopup="dialog">
      <Eye size={12} className="mr-1 inline" />Ver aqui
    </button>
    <dialog ref={dialog} className="document-preview-dialog" aria-label="Pré-visualização do documento" onClose={() => setOpen(false)}>
      <button type="button" className="table-link !text-[12px]" onClick={() => toggle(false)}><EyeOff size={12} className="mr-1 inline" />Fechar</button>
      {open && (mime.startsWith("image/")
        // eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL behind an audited redirect.
        ? <img src={src} alt="Pré-visualização do documento" />
        : <object data={src} type="application/pdf" aria-label="Pré-visualização do PDF"><a className="table-link action-control" href={src} target="_blank" rel="noreferrer">Abrir PDF em nova aba</a></object>)}
    </dialog>
  </>;
}
