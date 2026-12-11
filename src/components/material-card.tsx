import type { ReactNode } from "react";
import { Download, FileText, Film } from "lucide-react";
import { CopyButton } from "@/components/copy-button";

export type Material = { id: string; title: string; description: string | null; kind: string; object_path: string; mime_type: string; caption: string | null; starts_on: string | null; ends_on: string | null; active?: boolean; audience?: string; segment?: string | null; created_at: string };
export const MATERIAL_KINDS: Record<string, string> = { banner: "Banner", cartaz: "Cartaz", post: "Post", story: "Story", video: "Vídeo", promocao: "Promoção", outro: "Material" };
/** File name for the download: title plus the original extension. */
export const downloadName = (material: Material) => `${material.title.replace(/[^\p{L}\p{N} _-]/gu, "").trim().slice(0, 60) || "material"}.${material.object_path.split(".").pop()}`;
const day = (value: string) => value.split("-").reverse().join("/");

/** Preview, download and ready-made caption of one marketing material. */
export function MaterialCard({ material, url, downloadUrl, footer, share, chronicle = false }: { chronicle?: boolean; material: Material; url: string; downloadUrl: string; footer?: ReactNode; share?: string }) {
  return <article className={`material-card${chronicle ? " chronicle-widget" : ""} ${material.active === false ? "is-muted" : ""}`}>
    <a className="material-thumb" href={url} target="_blank" rel="noreferrer" aria-label={`Abrir ${material.title}`}>
      {material.mime_type.startsWith("image/")
        // eslint-disable-next-line @next/next/no-img-element -- public file in the storage bucket.
        ? <img src={url} alt={material.title} loading="lazy" />
        : material.mime_type === "video/mp4" ? <video src={url} muted playsInline preload="metadata" /> : <span className="material-icon">{material.mime_type === "application/pdf" ? <FileText size={34} /> : <Film size={34} />}<small>PDF</small></span>}
      <span className="material-kind">{MATERIAL_KINDS[material.kind] ?? material.kind}</span>
    </a>
    <div className="material-body">
      <strong>{material.title}</strong>
      {(material.starts_on || material.ends_on) && <small className="material-dates">{material.starts_on ? `De ${day(material.starts_on)} ` : ""}{material.ends_on ? `até ${day(material.ends_on)}` : ""}</small>}
      {material.description && <p>{material.description}</p>}
      <div className="inline-actions">
        <a className={chronicle ? "chronicle-button" : "button-primary"} data-primary={chronicle || undefined} href={downloadUrl}><Download size={14} /> Baixar</a>
        {material.caption && <CopyButton value={share ? `${material.caption}\n\n${share}` : material.caption} label="Copiar legenda" className={chronicle ? "chronicle-button" : undefined} />}
      </div>
      {footer}
    </div>
  </article>;
}
