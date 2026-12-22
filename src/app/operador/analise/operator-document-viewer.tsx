"use client";

import { useEffect, useId, useState } from "react";
import { Check, ChevronLeft, ChevronRight, Download, RotateCw, ZoomIn, ZoomOut } from "lucide-react";
import { setDocumentProblem } from "@/app/actions/credit-queue";
import { documentSrc } from "@/lib/preview/document-src.mjs";

export type AnalysisDocument = {
  id: string;
  label: string;
  mime: string;
  group: string;
  flagged: string | null;
  precheck: { status: string; summary: string | null; findings: string[]; matchesForm: boolean | null } | null;
};

export const REQUEST_DOCUMENT_EVENT = "credit:request-document";
export const DECISION_HOLD_EVENT = "credit:decision-hold";

export function OperatorDocumentViewer({ documents, canCredit, preview = false }: { documents: AnalysisDocument[]; canCredit: boolean; preview?: boolean }) {
  const viewerId = useId();
  const [index, setIndex] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [checked, setChecked] = useState<string[]>([]);
  const [flagging, setFlagging] = useState(false);
  const [comparing, setComparing] = useState(false);
  const [otherId, setOtherId] = useState("");
  const [holding, setHolding] = useState(false);

  useEffect(() => {
    const onHold = (event: Event) => setHolding((event as CustomEvent<boolean>).detail === true);
    window.addEventListener(DECISION_HOLD_EVENT, onHold);
    return () => window.removeEventListener(DECISION_HOLD_EVENT, onHold);
  }, []);

  const choose = (value: number) => { setIndex(value); setZoom(1); setRotation(0); setFlagging(false); };

  useEffect(() => {
    if (!documents.length) return;
    const onKey = (event: globalThis.KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (event.ctrlKey || event.metaKey || event.altKey || (target && (["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) || target.isContentEditable))) return;
      if (["ArrowRight", "ArrowLeft", "+", "=", "-"].includes(event.key)) event.preventDefault();
      if (event.key === "ArrowRight") setIndex((value) => Math.min(documents.length - 1, value + 1));
      if (event.key === "ArrowLeft") setIndex((value) => Math.max(0, value - 1));
      if (event.key === "+" || event.key === "=") setZoom((value) => Math.min(4, value + 0.25));
      if (event.key === "-") setZoom((value) => Math.max(0.5, value - 0.25));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [documents.length]);

  if (!documents.length) return <div className="a2-empty"><strong>Nenhum documento ativo</strong><p>Se faltar um arquivo, solicite o reenvio na decisão.</p></div>;
  const current = documents[Math.min(index, documents.length - 1)];
  const image = current.mime.startsWith("image/");
  const others = documents.filter((document) => document.id !== current.id);
  const other = others.find((document) => document.id === otherId) ?? others[0] ?? null;
  const done = checked.includes(current.id);
  const reviewed = documents.filter((document) => checked.includes(document.id)).length;
  const documentStatus = (document: AnalysisDocument) => document.flagged || document.precheck?.status === "attention"
    ? ["atenção", "warning"] as const
    : document.precheck?.status === "ok"
      ? ["precheck ok", "success"] as const
      : ["sem leitura", "neutral"] as const;
  const shortLabel = (label: string) => {
    const [name, monthText] = label.split(" · ");
    const compactName = name.replace(/^Comprovante de /, "").replace(/^Extrato bancário$/, "Extrato");
    if (!monthText) return compactName;
    const match = monthText.match(/^([a-zçãé]+) de (\d{4})$/i);
    if (!match) return compactName;
    const months: Record<string, string> = { janeiro: "jan", fevereiro: "fev", março: "mar", abril: "abr", maio: "mai", junho: "jun", julho: "jul", agosto: "ago", setembro: "set", outubro: "out", novembro: "nov", dezembro: "dez" };
    return `${compactName} ${months[match[1].toLowerCase()] ?? match[1].slice(0, 3).toLowerCase()}/${match[2].slice(-2)}`;
  };
  const renderFile = (document: AnalysisDocument, secondary = false) => document.mime.startsWith("image/")
    // eslint-disable-next-line @next/next/no-img-element -- signed access passes through the audited document route.
    ? <img src={documentSrc(document.id, document.mime, preview)} alt={document.label} style={secondary ? undefined : { transform: `scale(${zoom}) rotate(${rotation}deg)`, transformOrigin: "center top" }} />
    : <iframe src={documentSrc(document.id, document.mime, preview)} title={document.label} />;

  return <div className="a2-doc-viewer">
    <div className="a2-doc-toolbar">
      <div className="a2-doc-picker">
        <button type="button" className="a2-doc-step" onClick={() => choose(Math.max(0, index - 1))} disabled={index === 0} aria-label="Arquivo anterior"><ChevronLeft size={18} aria-hidden="true" /></button>
        <div className="a2-doc-tabs" role="tablist" aria-label="Documentos da ficha">
          {documents.map((document, position) => { const [status, tone] = documentStatus(document); return <button key={document.id} id={`${viewerId}-tab-${document.id}`} title={document.label} type="button" role="tab" aria-selected={current.id === document.id} aria-controls={`${viewerId}-panel-${document.id}`} className={`a2-doc-tab${current.id === document.id ? " is-current" : ""}`} onClick={() => choose(position)}><span>{position + 1} {shortLabel(document.label)}</span><small className={`a2-doc-status is-${tone}`} title={status} aria-label={status}><i aria-hidden="true" /> <span className="a2-sr-only">{status}</span></small>{checked.includes(document.id) && <span className="a2-doc-checked" aria-label="Conferido">✓</span>}</button>; })}
        </div>
        <button type="button" className="a2-doc-step" onClick={() => choose(Math.min(documents.length - 1, index + 1))} disabled={index === documents.length - 1} aria-label="Próximo arquivo"><ChevronRight size={18} aria-hidden="true" /></button>
        <span className="a2-doc-progress">{reviewed} de {documents.length} conferidos</span>
      </div>
      <div className="a2-doc-tools">
        {image && <><button type="button" onClick={() => setZoom((value) => Math.max(0.5, value - 0.25))} aria-label="Diminuir zoom"><ZoomOut size={16} /></button><button type="button" onClick={() => setZoom((value) => Math.min(4, value + 0.25))} aria-label="Aumentar zoom"><ZoomIn size={16} /></button><button type="button" onClick={() => setRotation((value) => (value + 90) % 360)} aria-label="Girar imagem"><RotateCw size={16} /></button></>}
        {others.length > 0 && <button className="a2-button is-secondary" type="button" aria-pressed={comparing} onClick={() => setComparing((value) => !value)}>{comparing ? "Fechar comparação" : "Comparar"}</button>}
        <a className="a2-button is-secondary" href={documentSrc(current.id, current.mime, preview)} target="_blank" rel="noreferrer"><Download size={14} aria-hidden="true" /> Abrir em nova aba</a>
      </div>
    </div>

    {(current.flagged || current.precheck) && <div className={`a2-alert ${current.flagged || current.precheck?.status === "attention" ? "is-warning" : "is-info"}`}>
      {current.flagged && <p><strong>Problema marcado:</strong> {current.flagged}</p>}
      {current.precheck && current.precheck.status !== "pending" && <p><strong>Pré-checagem automática:</strong> {current.precheck.matchesForm === false ? "os dados divergem da ficha" : current.precheck.matchesForm ? "os dados parecem conferir com a ficha" : "sem leitura conclusiva"}{[current.precheck.summary, ...current.precheck.findings].filter(Boolean).length ? ` · ${[current.precheck.summary, ...current.precheck.findings].filter(Boolean).join(" · ")}` : ""}. A conferência é humana.</p>}
    </div>}

    {comparing && other && <label className="a2-field a2-doc-compare">Comparar com<select value={other.id} onChange={(event) => setOtherId(event.target.value)}>{others.map((document) => <option key={document.id} value={document.id}>{document.label}</option>)}</select></label>}
    <div className={`a2-doc-stage${comparing && other ? " is-comparing" : ""}`}>
      <div className="a2-doc-canvas" key={current.id} id={`${viewerId}-panel-${current.id}`} role="tabpanel" aria-labelledby={`${viewerId}-tab-${current.id}`} aria-label={current.label} tabIndex={0}>{renderFile(current)}</div>
      {comparing && other && <div className="a2-doc-canvas" key={other.id} role="group" aria-label={`Comparação: ${other.label}`} tabIndex={0}>{renderFile(other, true)}</div>}
    </div>

    <div className="a2-doc-actions">
      {canCredit && (current.flagged
        ? <form action={setDocumentProblem}><input type="hidden" name="document_id" value={current.id} /><input type="hidden" name="issue" value="" /><button className="a2-button is-secondary" type="submit"><Check size={14} /> Remover problema</button></form>
        : <button className={`a2-button${done ? " is-secondary" : ""}`} type="button" aria-pressed={done} onClick={() => setChecked((list) => done ? list.filter((id) => id !== current.id) : [...list, current.id])}><Check size={14} /> {done ? "Conferido nesta sessão" : "Marcar conferido"}</button>)}
      {canCredit && <button className="a2-button is-secondary" type="button" aria-expanded={flagging} onClick={() => setFlagging((value) => !value)}>{flagging ? "Cancelar marcação" : "Marcar problema"}</button>}
      {canCredit && <button className="a2-button is-secondary" type="button" disabled={holding} onClick={() => window.dispatchEvent(new CustomEvent(REQUEST_DOCUMENT_EVENT, { detail: { group: current.group, label: current.label } }))}>Pedir reenvio</button>}
    </div>

    {flagging && canCredit && <form className="a2-doc-flag" action={async (formData) => { await setDocumentProblem(formData); setFlagging(false); }}>
      <input type="hidden" name="document_id" value={current.id} /><label className="a2-field">Descreva o problema<input name="issue" required maxLength={300} placeholder="Ex.: nome diferente da ficha" /></label><button className="a2-button is-primary" type="submit">Salvar</button>
    </form>}
    <p className="a2-doc-hint">← → troca o arquivo; + e − ajustam o zoom. “Marcar conferido” vale só nesta sessão.</p>
  </div>;
}
