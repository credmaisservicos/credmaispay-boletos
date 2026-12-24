import { Sparkles } from "lucide-react";
import { FINDING_GROUP_LABELS, findingGroup } from "@/lib/ai/findings";

export type AiReview = { recommendation: string; summary: string; points: unknown; auto_result: string | null; created_at: string; documents_ok?: boolean; document_findings?: unknown };

const LABELS: Record<string, [string, string]> = {
  approve: ["Sugere aprovar", "status-approved"],
  reject: ["Sugere recusar", "status-declined"],
  request_info: ["Sugere pedir informações", "status-pending"],
  unavailable: ["Sem parecer", "status-pending"],
};
// Why an "approve" opinion still came to a person (first rule that did not pass).
const AUTO_REASONS: Record<string, string> = {
  termos_estimados: "a ficha online usa condições estimadas e requer análise humana",
  desligada: "aprovação automática desligada",
  valor: "valor acima do limite automático",
  sinais: "há sinais de atenção",
  documentos: "documento marcado com problema",
  historico: "histórico de pagamento curto",
  atrasos: "histórico com atraso, acordo ou baixa",
};

/** AI opinion on the application: a suggestion for the analyst, never a decision on its own. */
/** AI pre-check of one document, labelled for the operator ("Extrato · 2026-09"). */
export type PrecheckLine = { label: string; status: string; summary: string | null; findings: string[] };

const Tag = ({ text }: { text: string }) => { const group = findingGroup(text); return group ? <span className={`finding-tag is-${group}`}>{FINDING_GROUP_LABELS[group]}</span> : null; };

export function AiReviewCard({ review, prechecks = [] }: { review: AiReview | null; prechecks?: PrecheckLine[] }) {
  const attention = prechecks.filter((item) => item.status === "attention");
  const attentionLink = attention.length > 0 && <p className="status-explainer"><a className="table-link action-control" href="#documentos">{attention.length} {attention.length === 1 ? "documento precisa" : "documentos precisam"} de atenção · ver na lista</a></p>;
  if (!review && !attention.length) return null;
  if (!review) return <section className="detail-card insights-card">
    <div className="form-panel-heading"><span className="form-step"><Sparkles size={15} /></span><div><h2>Pré-checagem da IA</h2><p>Confira os avisos junto ao documento correspondente.</p></div></div>
    {attentionLink}
  </section>;
  const [label, tone] = LABELS[review.recommendation] ?? LABELS.unavailable;
  const points = Array.isArray(review.points) ? review.points.filter((item): item is string => typeof item === "string") : [];
  const findings = Array.isArray(review.document_findings) ? review.document_findings.filter((item): item is string => typeof item === "string" && !points.includes(item)) : [];
  const detailCount = points.length + findings.length;
  const autoReason = review.recommendation === "approve" && review.auto_result ? AUTO_REASONS[review.auto_result] : null;
  return <section className="detail-card insights-card">
    <div className="form-panel-heading"><span className="form-step"><Sparkles size={15} /></span><div><h2>Parecer da IA</h2><p>A decisão é sempre do analista.</p></div></div>
    <p className="ai-review-result"><span className={`status-pill ${tone}`}>{label}</span></p>
    <p className="ai-review-summary">{review.summary}</p>
    {autoReason && <p className="status-explainer">Aprovação automática não aplicada: {autoReason}.</p>}
    {attentionLink}
    <details className="sd-ai-details"><summary>{detailCount ? `Ver parecer completo e ${detailCount} apontamentos` : "Ver parecer completo"}</summary>
      <p className="ai-review-summary-full">{review.summary}</p>
      {points.length > 0 && <ul className="insight-list">{points.map((point) => <li key={point}>{point}</li>)}</ul>}
      {findings.length > 0 && <><p className="status-explainer"><strong>Conferência dos documentos: {review.documents_ok ? "sem divergências" : "requer atenção"}</strong></p><ul className="insight-list">{findings.map((item) => <li key={item}><Tag text={item} /> {item}</li>)}</ul></>}
    </details>
  </section>;
}
