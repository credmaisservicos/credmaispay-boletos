"use client";

import { useState } from "react";
import { Check, Copy, Download, FileText, Film } from "lucide-react";

type MaterialPreviewData = { title: string; description: string | null; kind: string; mime_type: string; caption: string | null; starts_on: string | null; ends_on: string | null };
const KIND_LABELS: Record<string, string> = { banner: "Banner", cartaz: "Cartaz", post: "Post", story: "Story", video: "Vídeo", promocao: "Promoção", outro: "Material" };
const day = (value: string) => value.split("-").reverse().join("/");

export function OperatorMaterialPreview({ material, url, downloadUrl }: { material: MaterialPreviewData; url: string; downloadUrl: string }) {
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);
  async function copyCaption() {
    if (!material.caption) return;
    try { await navigator.clipboard.writeText(material.caption); setCopied(true); setCopyError(false); }
    catch { setCopyError(true); }
  }
  return <>
    <a className="omt-preview" href={url} target="_blank" rel="noreferrer" aria-label={`Abrir ${material.title}`}>
      {material.mime_type.startsWith("image/")
        // eslint-disable-next-line @next/next/no-img-element -- arquivo público no bucket de materiais.
        ? <img src={url} alt={material.title} loading="lazy" />
        : material.mime_type === "video/mp4" ? <video src={url} muted playsInline preload="metadata" /> : <span>{material.mime_type === "application/pdf" ? <FileText size={32} /> : <Film size={32} />}<small>{material.mime_type === "application/pdf" ? "PDF" : "Arquivo"}</small></span>}
      <b>{KIND_LABELS[material.kind] ?? material.kind}</b>
    </a>
    <div className="omt-content"><h3>{material.title}</h3>{(material.starts_on || material.ends_on) && <small>{material.starts_on ? `De ${day(material.starts_on)} ` : ""}{material.ends_on ? `até ${day(material.ends_on)}` : ""}</small>}{material.description && <p>{material.description}</p>}
      <div className="omt-actions"><a className="a2-button is-primary" href={downloadUrl}><Download size={14} aria-hidden="true" /> Baixar</a>{material.caption && <button className="a2-button is-secondary" type="button" onClick={copyCaption}>{copied ? <Check size={14} /> : <Copy size={14} />} {copied ? "Legenda copiada" : "Copiar legenda"}</button>}</div>{copyError && <small className="omt-copy-error" role="status">Não foi possível copiar. Selecione a legenda no conteúdo do material.</small>}{material.caption && <details className="omt-caption"><summary>Ver legenda</summary><p>{material.caption}</p></details>}
    </div>
  </>;
}
