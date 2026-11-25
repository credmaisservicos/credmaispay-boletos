"use client";

import { useRef, useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { documentSrc } from "@/lib/preview/document-src.mjs";

/**
 * Opens the document inside the page only on request (each opening is audited by the document route).
 * Images render inline; PDFs in an embedded viewer, with the new-tab link as fallback.
 */
export function DocumentPreview({ id, mime, label, preview = false }: { id: string; mime: string; label: string; preview?: boolean }) {
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const src = documentSrc(id, mime, preview);
  // Native modal dialog: large preview, Esc closes, focus returns to the button.
  const toggle = (value: boolean) => { setOpen(value); if (value) dialog.current?.showModal(); else dialog.current?.close(); };
  return <>
    <button type="button" className="table-link action-control" onClick={() => toggle(true)} aria-haspopup="dialog" aria-label={`Ver aqui: ${label}`}>
      <Eye size={14} className="mr-1 inline" aria-hidden="true" />Ver aqui
    </button>
    <dialog ref={dialog} className="document-preview-dialog" aria-label={`Pré-visualização: ${label}`} onClose={() => setOpen(false)}>
      <button type="button" className="table-link action-control" onClick={() => toggle(false)}><EyeOff size={14} className="mr-1 inline" aria-hidden="true" />Fechar</button>
      {open && (mime.startsWith("image/")
        // eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL behind an audited redirect.
        ? <img src={src} alt={label} />
        : <object data={src} type="application/pdf" aria-label={label}><a className="table-link action-control" href={src} target="_blank" rel="noreferrer">Abrir PDF em nova aba</a></object>)}
    </dialog>
  </>;
}
