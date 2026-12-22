import { AdminPanel } from "@/components/operator/admin-ui";

type Review = { recommendation: string; summary: string; points: unknown; auto_result: string | null; documents_ok?: boolean; document_findings?: unknown };
type PrecheckLine = { label: string; status: string; summary: string | null; findings: string[] };

const LABELS: Record<string, string> = { approve: "Sugere aprovar", reject: "Sugere recusar", request_info: "Sugere pedir informações", unavailable: "Sem parecer" };
/** One word for the verdict line; the AI only suggests, the operator decides. */
const VERDICT: Record<string, string> = { approve: "Aprovar", reject: "Não aprovar", request_info: "Pedir informações" };
/** First sentence of the AI summary, enough to say why. */
const firstSentence = (text: string) => (text.match(/^.*?[.!?](\s|$)/)?.[0] ?? text).trim();
const AUTO_REASONS: Record<string, string> = { desligada: "aprovação automática desligada", valor: "valor acima do limite automático", sinais: "há sinais de atenção", documentos: "documento marcado com problema", historico: "histórico de pagamento curto", atrasos: "histórico com atraso, acordo ou baixa" };
const strings = (items: unknown) => Array.isArray(items) ? items.filter((item): item is string => typeof item === "string") : [];

export function OperatorAiSummary({ review, prechecks }: { review: Review | null; prechecks: PrecheckLine[] }) {
  const attention = prechecks.filter((item) => item.status === "attention");
  if (!review && !attention.length) return null;
  const points = strings(review?.points);
  const findings = strings(review?.document_findings).filter((item) => !points.includes(item));
  const tone = review?.recommendation === "approve" ? "success" : review?.recommendation === "reject" ? "danger" : "warning";
  const autoReason = review?.recommendation === "approve" && review.auto_result ? AUTO_REASONS[review.auto_result] : null;
  return <AdminPanel title={review ? "Parecer da IA" : "Pré-checagem dos documentos"} description="A IA auxilia a conferência. A decisão é sempre humana.">
    {review ? <><div className={`a2-ai-verdict is-${tone}`} role="status"><span className="a2-ai-verdict-label">Sugestão da IA</span><strong>{VERDICT[review.recommendation] ?? LABELS.unavailable}</strong><p>{firstSentence(review.summary)}</p><small>Sugestão. A decisão é sua.</small></div>{autoReason && <p className="a2-ai-note">Aprovação automática não aplicada: {autoReason}.</p>}</> : <p className="a2-ai-note">Confira os avisos junto aos documentos indicados.</p>}
    {attention.length > 0 && <p className="a2-ai-note"><a href="#analysis-documents">{attention.length} documento(s) precisam de atenção · ir aos arquivos</a></p>}
    {review && <details className="a2-ai-details"><summary>Ver parecer completo{points.length + findings.length ? ` · ${points.length + findings.length} apontamentos` : ""}</summary><p>{review.summary}</p>
      {points.length > 0 && <ul>{points.map((point) => <li key={point}>{point}</li>)}</ul>}
      {findings.length > 0 && <><p><strong>Conferência documental: {review.documents_ok ? "sem divergências" : "requer atenção"}</strong></p><ul>{findings.map((item) => <li key={item}>{item}</li>)}</ul></>}
    </details>}
  </AdminPanel>;
}
