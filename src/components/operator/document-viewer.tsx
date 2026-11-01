"use client";

import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, ExternalLink } from "lucide-react";

export type ViewerDocument = { id: string; label: string; mime: string; flagged?: string | null };

/**
 * Side-by-side document viewer for the analysis mode. Arrow keys (← →) switch documents.
 * Each opening goes through the audited document route.
 */
export function DocumentViewer({ documents }: { documents: ViewerDocument[] }) {
  const [index, setIndex] = useState(0);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return;
      if (event.key === "ArrowRight") setIndex((value) => Math.min(documents.length - 1, value + 1));
      if (event.key === "ArrowLeft") setIndex((value) => Math.max(0, value - 1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [documents.length]);
  if (!documents.length) return <div className="viewer-empty">Nenhum documento ativo nesta solicitação.</div>;
  const current = documents[Math.min(index, documents.length - 1)];
  return <div className="doc-viewer">
    <div className="doc-viewer-tabs" role="tablist" aria-label="Documentos">
      {documents.map((document, position) => <button key={document.id} type="button" role="tab" aria-selected={position === index} className={document.flagged ? "is-flagged" : ""} onClick={() => setIndex(position)}>{document.label}</button>)}
    </div>
    <div className="doc-viewer-bar">
      <button type="button" onClick={() => setIndex(Math.max(0, index - 1))} disabled={index === 0} aria-label="Documento anterior"><ChevronLeft size={16} /></button>
      <span>{index + 1} de {documents.length} · {current.label}{current.flagged ? ` · problema: ${current.flagged}` : ""}</span>
      <button type="button" onClick={() => setIndex(Math.min(documents.length - 1, index + 1))} disabled={index === documents.length - 1} aria-label="Próximo documento"><ChevronRight size={16} /></button>
      <a href={`/api/documentos/${current.id}`} target="_blank" rel="noreferrer" aria-label="Abrir em nova aba"><ExternalLink size={15} /></a>
    </div>
    <div className="doc-viewer-frame" key={current.id}>
      {current.mime.startsWith("image/")
        // eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL behind an audited redirect.
        ? <img src={`/api/documentos/${current.id}`} alt={current.label} />
        : <object data={`/api/documentos/${current.id}`} type="application/pdf" aria-label={current.label}><a className="table-link" href={`/api/documentos/${current.id}`} target="_blank" rel="noreferrer">Abrir PDF em nova aba</a></object>}
    </div>
    <p className="doc-viewer-hint">Use as setas ← → do teclado para trocar de documento.</p>
  </div>;
}
