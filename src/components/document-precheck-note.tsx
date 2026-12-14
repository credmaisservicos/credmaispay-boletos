import { CheckCircle2, LoaderCircle, Sparkles, TriangleAlert } from "lucide-react";

export type DocumentPrecheck = { document_id: string; status: string; summary: string | null; findings: unknown; created_at: string };

/** AI pre-check shown next to a document (store and operator). Advisory only: it never blocks anything. */
export function DocumentPrecheckNote({ precheck, compact = false }: { precheck: DocumentPrecheck | undefined; compact?: boolean }) {
  if (!precheck) return null;
  const findings = Array.isArray(precheck.findings) ? precheck.findings.filter((item): item is string => typeof item === "string") : [];
  if (precheck.status === "pending") return <small className="precheck-note is-pending"><LoaderCircle size={12} className="spin" aria-hidden /> IA conferindo o documento…</small>;
  const tone = precheck.status === "ok" ? "is-ok" : precheck.status === "attention" ? "is-attention" : "is-unavailable";
  const Icon = precheck.status === "ok" ? CheckCircle2 : precheck.status === "attention" ? TriangleAlert : Sparkles;
  return <div className={`precheck-note ${tone}`}>
    <Icon size={12} aria-hidden />
    <div className="precheck-copy">
      <span><strong>Pré-checagem da IA:</strong> {precheck.summary ?? "sem resultado"}</span>
      {findings.length > 0 && (compact
        ? <details className="sd-precheck-details"><summary>Ver {findings.length} achado(s)</summary><ul>{findings.map((finding, index) => <li key={`${index}-${finding}`}>{finding}</li>)}</ul></details>
        : <span>{findings.join(" · ")}</span>)}
    </div>
  </div>;
}
