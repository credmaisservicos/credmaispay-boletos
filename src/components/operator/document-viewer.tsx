"use client";

import { useEffect, useId, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { ChevronLeft, ChevronRight, ExternalLink, RotateCw, ZoomIn, ZoomOut } from "lucide-react";

export type ViewerDocument = { id: string; label: string; mime: string; flagged?: string | null };

/**
 * Side-by-side document viewer for the analysis mode. Arrow keys (← →) switch documents.
 * Each opening goes through the audited document route.
 */
export function DocumentViewer({ documents }: { documents: ViewerDocument[] }) {
  const viewerId = useId();
  const [index, setIndex] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const choose = (value: number) => { setIndex(value); setZoom(1); setRotation(0); };
  const navigateTabs = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const next = event.key === "ArrowRight" ? (index + 1) % documents.length
      : event.key === "ArrowLeft" ? (index - 1 + documents.length) % documents.length
        : event.key === "Home" ? 0 : event.key === "End" ? documents.length - 1 : null;
    if (next === null) return;
    event.preventDefault();
    event.stopPropagation();
    choose(next);
    event.currentTarget.querySelectorAll<HTMLButtonElement>("button")[next]?.focus();
  };
  useEffect(() => {
    if (!documents.length) return;
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (event.ctrlKey || event.metaKey || event.altKey || (target && (["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) || target.isContentEditable || target.closest(".doc-viewer-tabs")))) return;
      if (["ArrowRight", "ArrowLeft", "+", "=", "-", "r", "R"].includes(event.key)) event.preventDefault();
      if (event.key === "ArrowRight") { setIndex((value) => Math.min(documents.length - 1, value + 1)); setZoom(1); setRotation(0); }
      if (event.key === "ArrowLeft") { setIndex((value) => Math.max(0, value - 1)); setZoom(1); setRotation(0); }
      if (event.key === "+" || event.key === "=") setZoom((value) => Math.min(4, value + 0.25));
      if (event.key === "-") setZoom((value) => Math.max(0.5, value - 0.25));
      if (event.key.toLowerCase() === "r") setRotation((value) => (value + 90) % 360);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [documents.length]);
  if (!documents.length) return <div className="viewer-empty">Nenhum documento ativo nesta solicitação.</div>;
  const current = documents[Math.min(index, documents.length - 1)];
  return <div className="doc-viewer">
    <div className="doc-viewer-tabs" role="tablist" aria-label="Documentos" onKeyDown={navigateTabs}>
      {documents.map((document, position) => <button key={document.id} id={`${viewerId}-${document.id}`} type="button" role="tab" aria-selected={position === index} aria-controls={`${viewerId}-panel`} tabIndex={position === index ? 0 : -1} className={document.flagged ? "is-flagged" : ""} onClick={() => choose(position)}>{document.label}</button>)}
    </div>
    <div className="doc-viewer-bar">
      <button type="button" onClick={() => choose(Math.max(0, index - 1))} disabled={index === 0} aria-label="Documento anterior"><ChevronLeft size={16} /></button>
      <span>{index + 1} de {documents.length} · {current.label}{current.flagged ? ` · problema: ${current.flagged}` : ""}</span>
      <button type="button" onClick={() => choose(Math.min(documents.length - 1, index + 1))} disabled={index === documents.length - 1} aria-label="Próximo documento"><ChevronRight size={16} /></button>
      {current.mime.startsWith("image/") && <><button type="button" onClick={() => setZoom((value) => Math.max(0.5, value - 0.25))} aria-label="Diminuir zoom"><ZoomOut size={15} /></button><button type="button" onClick={() => setZoom((value) => Math.min(4, value + 0.25))} aria-label="Aumentar zoom"><ZoomIn size={15} /></button><button type="button" onClick={() => setRotation((value) => (value + 90) % 360)} aria-label="Girar"><RotateCw size={15} /></button></>}
      <a href={`/api/documentos/${current.id}`} target="_blank" rel="noreferrer" aria-label="Abrir em nova aba"><ExternalLink size={15} /></a>
    </div>
    <div className="doc-viewer-frame" key={current.id} id={`${viewerId}-panel`} role="tabpanel" aria-labelledby={`${viewerId}-${current.id}`} tabIndex={0}>
      {current.mime.startsWith("image/")
        // eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL behind an audited redirect.
        ? <img src={`/api/documentos/${current.id}`} alt={current.label} style={{ transform: `scale(${zoom}) rotate(${rotation}deg)`, transformOrigin: "center top", transition: "transform .15s" }} />
        : <object data={`/api/documentos/${current.id}`} type="application/pdf" aria-label={current.label}><a className="table-link action-control" href={`/api/documentos/${current.id}`} target="_blank" rel="noreferrer">Abrir PDF em nova aba</a></object>}
    </div>
    <p className="doc-viewer-hint">Teclado: ← → troca de documento, + e − dão zoom, R gira a imagem.</p>
  </div>;
}
