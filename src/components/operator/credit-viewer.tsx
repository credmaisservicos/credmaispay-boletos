"use client";

import { useEffect, useId, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { Check, Download, RotateCw, Sparkles, ZoomIn, ZoomOut } from "lucide-react";
import { setDocumentProblem } from "@/app/actions/credit-queue";
import { documentSrc } from "@/lib/preview/document-src.mjs";

export type CreditDocument = {
  id: string;
  label: string;
  mime: string;
  /** Requested-document group of the decision form (identity, address, bank_statement, income, other). */
  group: string;
  flagged: string | null;
  /** AI pre-check: only a suggestion for the analyst. */
  precheck: { status: string; summary: string | null; findings: string[]; matchesForm: boolean | null } | null;
};

/** Event the decision panel listens to: "ask the store to send this document again". */
export const REQUEST_DOCUMENT_EVENT = "credit:request-document";
/** Sent by the decision panel (detail: boolean) while the 8 s confirmation runs; the request button stays off meanwhile. */
export const DECISION_HOLD_EVENT = "credit:decision-hold";

/**
 * Large document viewer of the sequence screen: thumbnails, zoom/rotation and the document actions.
 * Arrow keys switch documents, + and - zoom. Each opening goes through the audited document route;
 * the thumbnails are labels (not images) so browsing does not create an access record per file.
 */
export function CreditViewer({ documents, canCredit, preview = false }: { documents: CreditDocument[]; canCredit: boolean; preview?: boolean }) {
  const viewerId = useId();
  const [index, setIndex] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [checked, setChecked] = useState<string[]>([]);
  const [flagging, setFlagging] = useState(false);
  const [comparing, setComparing] = useState(false);
  const [otherId, setOtherId] = useState<string | null>(null);
  const [holding, setHolding] = useState(false);
  useEffect(() => {
    const onHold = (event: Event) => setHolding((event as CustomEvent<boolean>).detail === true);
    window.addEventListener(DECISION_HOLD_EVENT, onHold);
    return () => window.removeEventListener(DECISION_HOLD_EVENT, onHold);
  }, []);
  const choose = (value: number) => { setIndex(value); setZoom(1); setRotation(0); setFlagging(false); };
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
      if (event.ctrlKey || event.metaKey || event.altKey || (target && (["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) || target.isContentEditable || target.closest(".cv-thumbs")))) return;
      if (["ArrowRight", "ArrowLeft", "+", "=", "-"].includes(event.key)) event.preventDefault();
      if (event.key === "ArrowRight") { setIndex((value) => Math.min(documents.length - 1, value + 1)); setZoom(1); setRotation(0); }
      if (event.key === "ArrowLeft") { setIndex((value) => Math.max(0, value - 1)); setZoom(1); setRotation(0); }
      if (event.key === "+" || event.key === "=") setZoom((value) => Math.min(4, value + 0.25));
      if (event.key === "-") setZoom((value) => Math.max(0.5, value - 0.25));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [documents.length]);
  if (!documents.length) return <div className="cv-empty"><strong>Nenhum documento ativo nesta solicitação.</strong><span>Se faltar algo, use Ajuste na decisão para pedir à loja.</span></div>;
  const current = documents[Math.min(index, documents.length - 1)];
  const isImage = current.mime.startsWith("image/");
  const done = checked.includes(current.id);
  const precheck = current.precheck;
  // Side by side with another document (for example the identity document and a selfie, when the store sent one). Each opening is audited by the route.
  const others = documents.filter((document) => document.id !== current.id);
  const other = others.find((document) => document.id === otherId) ?? others[0] ?? null;
  return <div className="cv">
    <div className="cv-head"><h2>{current.label}</h2>
      <span className="cv-tools">{isImage && <>
        <button type="button" onClick={() => setZoom((value) => Math.max(0.5, value - 0.25))} aria-label="Diminuir zoom"><ZoomOut size={16} /></button>
        <button type="button" onClick={() => setZoom((value) => Math.min(4, value + 0.25))} aria-label="Aumentar zoom"><ZoomIn size={16} /></button>
        <button type="button" onClick={() => setRotation((value) => (value + 90) % 360)} aria-label="Girar"><RotateCw size={16} /></button></>}
      </span></div>
    {(current.flagged || precheck) && <p className={`cv-note${current.flagged || precheck?.status === "attention" ? " is-warn" : ""}`}>
      {current.flagged ? <>Problema marcado: {current.flagged}. </> : null}
      {precheck && precheck.status !== "pending" && <><Sparkles size={13} aria-hidden="true" /> Sugestão da IA: {precheck.matchesForm === false ? "os dados não parecem bater com a ficha" : precheck.matchesForm ? "os dados parecem bater com a ficha" : "sem leitura conclusiva"}{[precheck.summary, ...precheck.findings].filter(Boolean).length ? ` · ${[precheck.summary, ...precheck.findings].filter(Boolean).join(" · ")}` : ""}. A conferência é sua.</>}
    </p>}
    {comparing && other && <div className="cv-compare-pick"><label htmlFor={`${viewerId}-other`}>Comparar com</label>
      <select id={`${viewerId}-other`} value={other.id} onChange={(event) => setOtherId(event.target.value)}>{others.map((document) => <option key={document.id} value={document.id}>{document.label}</option>)}</select></div>}
    <div className={comparing && other ? "cv-compare" : undefined}>
    <div className="cv-frame" key={current.id} id={`${viewerId}-panel`} role="tabpanel" aria-labelledby={`${viewerId}-${current.id}`} tabIndex={0}>
      {isImage
        // eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL behind an audited redirect.
        ? <img src={documentSrc(current.id, current.mime, preview)} alt={current.label} style={{ transform: `scale(${zoom}) rotate(${rotation}deg)`, transformOrigin: "center top", transition: "transform .15s" }} />
        : <object data={documentSrc(current.id, current.mime, preview)} type="application/pdf" aria-label={current.label}><a className="table-link action-control" href={documentSrc(current.id, current.mime, preview)} target="_blank" rel="noreferrer">Abrir PDF em nova aba</a></object>}
    </div>
    {comparing && other && <div className="cv-frame" key={other.id} role="group" aria-label={`Comparação: ${other.label}`} tabIndex={0}>
      {other.mime.startsWith("image/")
        // eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL behind an audited redirect.
        ? <img src={documentSrc(other.id, other.mime, preview)} alt={other.label} />
        : <object data={documentSrc(other.id, other.mime, preview)} type="application/pdf" aria-label={other.label}><a className="table-link action-control" href={documentSrc(other.id, other.mime, preview)} target="_blank" rel="noreferrer">Abrir PDF em nova aba</a></object>}
    </div>}
    </div>
    <div className="cv-thumbs" role="tablist" aria-label="Documentos" onKeyDown={navigateTabs}>
      {documents.map((document, position) => <button key={document.id} id={`${viewerId}-${document.id}`} type="button" role="tab" aria-selected={position === index} aria-controls={`${viewerId}-panel`} tabIndex={position === index ? 0 : -1} className={document.flagged ? "is-flagged" : checked.includes(document.id) ? "is-done" : undefined} onClick={() => choose(position)}>
        <b>{position + 1}</b><span>{document.label}</span>{document.flagged ? <em>problema</em> : checked.includes(document.id) ? <em>conferido</em> : null}</button>)}
    </div>
    <div className="cv-acts">
      {canCredit && (current.flagged
        ? <form action={setDocumentProblem}><input type="hidden" name="document_id" value={current.id} /><input type="hidden" name="issue" value="" /><button type="submit"><Check size={14} aria-hidden="true" /> Documento ok (tirar o problema)</button></form>
        : <button type="button" aria-pressed={done} onClick={() => setChecked((list) => done ? list.filter((id) => id !== current.id) : [...list, current.id])}><Check size={14} aria-hidden="true" /> {done ? "Conferido (só nesta tela)" : "Documento ok"}</button>)}
      {others.length > 0 && <button type="button" aria-pressed={comparing} onClick={() => setComparing((value) => !value)}>{comparing ? "Fechar comparação" : "Comparar lado a lado"}</button>}
      {canCredit && <button type="button" aria-expanded={flagging} onClick={() => setFlagging((value) => !value)}>Marcar problema…</button>}
      {canCredit && <button type="button" disabled={holding} title={holding ? "Aguarde ou desfaça o registro em andamento." : undefined} onClick={() => window.dispatchEvent(new CustomEvent(REQUEST_DOCUMENT_EVENT, { detail: { group: current.group, label: current.label } }))}>Pedir novo envio</button>}
      <a href={documentSrc(current.id, current.mime, preview)} target="_blank" rel="noreferrer"><Download size={14} aria-hidden="true" /> Baixar</a>
    </div>
    {flagging && canCredit && <form className="cv-flag" action={async (formData) => { await setDocumentProblem(formData); setFlagging(false); }}>
      <input type="hidden" name="document_id" value={current.id} />
      <label htmlFor={`${viewerId}-issue`}>O que há de errado neste documento?</label>
      <input id={`${viewerId}-issue`} name="issue" required maxLength={300} placeholder="Ex.: nome diferente da ficha" />
      <button type="submit">Salvar problema</button>
    </form>}
    <p className="cv-hint">Teclado: ← → troca de documento, + e − dão zoom. “Ok” fora de um problema marcado é só uma lembrança desta tela.</p>
  </div>;
}
