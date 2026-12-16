import { AlertTriangle, Gauge, ShieldCheck } from "lucide-react";
import { formatCents } from "@/lib/ui/labels";

export type Commitment = { income_cents: number | null; proposed_monthly_cents: number; other_monthly_cents: number; other_sales: number; ratio: number | null };
export type Signal = { kind: string; text: string };

/** Income commitment and attention signals: facts to check. They never approve, reject or block. */
export function AnalysisInsights({ commitment, signals }: { commitment: Commitment | null; signals: Signal[] }) {
  const ratio = commitment?.ratio === null || commitment?.ratio === undefined ? null : Number(commitment.ratio);
  const tone = ratio === null ? "" : ratio > 0.3 ? "is-bad" : ratio > 0.2 ? "is-warn" : "is-good";
  return <section className="detail-card insights-card">
    <div className="form-panel-heading"><span className="form-step"><Gauge size={15} /></span><div><h2>Comprometimento de renda</h2><p>Parcelas por mês do CPF em todas as lojas sobre a renda informada.</p></div></div>
    {commitment && <div className={`commitment ${tone}`}>
      <strong>{ratio === null ? "Renda não informada" : `${Math.round(ratio * 100)}%`}</strong>
      <span>{formatCents(Number(commitment.proposed_monthly_cents))} desta proposta{Number(commitment.other_monthly_cents) ? ` + ${formatCents(Number(commitment.other_monthly_cents))} de ${commitment.other_sales} outra(s) compra(s) ativa(s)` : ""}{commitment.income_cents ? ` · renda ${formatCents(Number(commitment.income_cents))}` : ""}</span>
      {ratio !== null && <span className="commitment-bar"><span style={{ width: `${Math.min(100, Math.round(ratio * 100))}%` }} /></span>}
    </div>}
    <div className="insights-title-row"><h3 className="insights-title">Sinais para conferir</h3>{signals.length > 0 && <span className="insights-count">{signals.length}</span>}</div>
    {signals.length === 0 ? <p className="insight-ok"><ShieldCheck size={14} /> Nenhum sinal encontrado.</p>
      : <ul className="insight-list insight-list-compact">{signals.map((signal) => <li key={signal.kind}><AlertTriangle size={14} /> {signal.text}</li>)}</ul>}
    <p className="status-explainer">Apoio à análise. A decisão é sua; nada aqui aprova, recusa ou bloqueia.</p>
  </section>;
}
