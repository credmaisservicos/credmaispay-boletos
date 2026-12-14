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

export function AiReviewCard({ review, prechecks = [], compactPrechecks = false }: { review: AiReview | null; prechecks?: PrecheckLine[]; compactPrechecks?: boolean }) {
  const attention = prechecks.filter((item) => item.status === "attention");
  const precheckDetails = <ul className="insight-list">{attention.map((item) => <li key={item.label}><span className="finding-tag">{item.label}</span> {[item.summary, ...item.findings].filter(Boolean).join(" · ")}</li>)}</ul>;
  if (!review && !attention.length) return null;
  if (!review) return <section className="detail-card insights-card">
    <div className="form-panel-heading"><span className="form-step"><Sparkles size={15} /></span><div><h2>Pré-checagem da IA</h2><p>Conferência de cada documento feita no balcão. Sugestão; a decisão é sua.</p></div></div>
    {compactPrechecks ? <details className="sd-ai-details"><summary>Ver {attention.length} documento(s) com atenção</summary>{precheckDetails}</details> : precheckDetails}
  </section>;
  const [label, tone] = LABELS[review.recommendation] ?? LABELS.unavailable;
  const points = Array.isArray(review.points) ? review.points.filter((item): item is string => typeof item === "string") : [];
  const findings = Array.isArray(review.document_findings) ? review.document_findings.filter((item): item is string => typeof item === "string") : [];
  return <section className="detail-card insights-card">
    <div className="form-panel-heading"><span className="form-step"><Sparkles size={15} /></span><div><h2>Parecer da IA</h2><p>Lê a proposta, a renda, os sinais, o histórico do CPF e os documentos, conferidos com a ficha. Não recebe telefone nem e-mail.</p></div></div>
    <p><span className={`status-pill ${tone}`}>{label}</span></p>
    <p>{review.summary}</p>
    {points.length > 0 && <ul className="insight-list">{points.map((point) => <li key={point}>{point}</li>)}</ul>}
    {findings.length > 0 && <><p className="status-explainer"><strong>Documentos {review.documents_ok ? "conferem com a ficha" : "com pendência"}</strong></p>{compactPrechecks ? <details className="sd-ai-details"><summary>Ver detalhes dos documentos ({findings.length})</summary><ul className="insight-list">{findings.map((item) => <li key={item}><Tag text={item} /> {item}</li>)}</ul></details> : <ul className="insight-list">{findings.map((item) => <li key={item}><Tag text={item} /> {item}</li>)}</ul>}</>}
    {attention.length > 0 && <><p className="status-explainer"><strong>Pré-checagem no balcão: {attention.length} documento(s) com atenção</strong></p>{compactPrechecks ? <details className="sd-ai-details"><summary>Ver achados já mostrados nos documentos</summary>{precheckDetails}</details> : precheckDetails}</>}
    {review.recommendation === "approve" && review.auto_result && AUTO_REASONS[review.auto_result] && <p className="status-explainer">Não aprovada automaticamente: {AUTO_REASONS[review.auto_result]}.</p>}
    <p className="status-explainer">Sugestão. A decisão é sua.</p>
  </section>;
}
