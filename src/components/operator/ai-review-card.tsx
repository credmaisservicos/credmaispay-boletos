import { Sparkles } from "lucide-react";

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
export function AiReviewCard({ review }: { review: AiReview | null }) {
  if (!review) return null;
  const [label, tone] = LABELS[review.recommendation] ?? LABELS.unavailable;
  const points = Array.isArray(review.points) ? review.points.filter((item): item is string => typeof item === "string") : [];
  const findings = Array.isArray(review.document_findings) ? review.document_findings.filter((item): item is string => typeof item === "string") : [];
  return <section className="detail-card insights-card">
    <div className="form-panel-heading"><span className="form-step"><Sparkles size={15} /></span><div><h2>Parecer da IA</h2><p>Lê a proposta, a renda, os sinais e o histórico do CPF. Não vê nome, CPF, contato nem documentos.</p></div></div>
    <p><span className={`status-pill ${tone}`}>{label}</span></p>
    <p>{review.summary}</p>
    {points.length > 0 && <ul className="insight-list">{points.map((point) => <li key={point}>{point}</li>)}</ul>}
    {findings.length > 0 && <><p className="status-explainer"><strong>Documentos {review.documents_ok ? "conferem com a ficha" : "com pendência"}</strong></p><ul className="insight-list">{findings.map((item) => <li key={item}>{item}</li>)}</ul></>}
    {review.recommendation === "approve" && review.auto_result && AUTO_REASONS[review.auto_result] && <p className="status-explainer">Não aprovada automaticamente: {AUTO_REASONS[review.auto_result]}.</p>}
    <p className="status-explainer">Sugestão. A decisão é sua.</p>
  </section>;
}
