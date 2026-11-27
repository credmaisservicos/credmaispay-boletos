import type { SupabaseClient } from "@supabase/supabase-js";
import { recordAccessReview } from "@/app/actions/access-review";
import { loadAccessReview, type AccessReviewArea } from "@/lib/access-review";
import { formatDateTime } from "@/lib/ui/labels";
import { PendingSubmit } from "@/components/pending-submit";
import { ErrorNote } from "@/components/ui";

export async function AccessReviewCard({ client, area, result }: { client: SupabaseClient; area: AccessReviewArea; result?: string }) {
  const review = await loadAccessReview(client, area);
  return <section className="ob-card" id="revisar-acessos" aria-labelledby="access-review-title">
    <div className="ob-head"><h2 id="access-review-title">Revisar acessos</h2>{review?.due && <span className="status-pill status-pending">Revisão pendente</span>}</div>
    {result === "ok" && <p role="status">Revisão registrada.</p>}
    {result === "erro" && <p className="form-error" role="alert">Não foi possível registrar a revisão. Tente de novo.</p>}
    {!review ? <ErrorNote retry>Não foi possível consultar a última revisão.</ErrorNote> : <>
      <p>{review.reviewed_at && review.due_at ? `Última revisão em ${formatDateTime(review.reviewed_at)}. Próxima em ${formatDateTime(review.due_at)}.` : "A primeira revisão está pendente."}</p>
      <p>Confira na lista quem ainda precisa de acesso, seu papel e quando entrou pela última vez. Revise a equipe a cada 90 dias.</p>
      <form className="inline-actions" action={recordAccessReview}>
        <input type="hidden" name="area" value={area} />
        <label className="cancel-confirm"><input type="checkbox" name="confirm" value="yes" required /> Conferi quem tem acesso e os papéis da equipe</label>
        <PendingSubmit className="button-secondary" pendingLabel="Registrando…">Registrar revisão</PendingSubmit>
      </form>
    </>}
  </section>;
}
