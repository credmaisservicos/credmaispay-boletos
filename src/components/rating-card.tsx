import { PendingSubmit } from "@/components/pending-submit";
import { Star } from "lucide-react";
import { rateApplication } from "@/app/actions/improvements";

/** Store rates the analysis service once, after a decision (1 to 5, optional comment). */
export function RatingCard({ applicationId, rating }: { applicationId: string; rating: { rating: number; comment: string | null } | null }) {
  return <section className="detail-card">
    <h2><Star size={14} className="mr-1 inline" />Avalie o atendimento da análise</h2>
    {rating ? <p>Obrigado! Sua nota: {"★".repeat(rating.rating)}{"☆".repeat(5 - rating.rating)}{rating.comment ? ` · “${rating.comment}”` : ""}</p>
      : <form action={rateApplication} className="decision-form">
        <p className="status-explainer !mt-0">Sua opinião ajuda a CredMaisPay a melhorar o prazo e a clareza das respostas.</p>
        <input type="hidden" name="application_id" value={applicationId} />
        <fieldset className="rating-stars"><legend className="screen-reader-only">Nota de 1 a 5</legend>
          {[1, 2, 3, 4, 5].map((value) => <label key={value}><input type="radio" name="rating" value={value} required /> <span>{value}</span></label>)}</fieldset>
        <div className="form-field"><label htmlFor="rating-comment">Comentário (opcional)</label><input id="rating-comment" name="comment" maxLength={500} /></div>
        <div><PendingSubmit className="button-secondary">Enviar avaliação</PendingSubmit></div>
      </form>}
  </section>;
}
