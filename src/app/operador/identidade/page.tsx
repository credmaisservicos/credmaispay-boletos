import type { SupabaseClient } from "@supabase/supabase-js";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/auth/access";
import { contractDocumentOcrEnabled } from "@/lib/identity/contract-document-ocr";
import { operatorCan } from "@/lib/operator/permissions";
import { formatCpf, formatDateTime } from "@/lib/ui/labels";
import { reviewContractIdentity } from "./actions";
import { DocumentOcrForm } from "./document-ocr-form";

const ARTIFACT_LABELS = { document: "Frente", "document-back": "Verso", "frame-0": "Selfie 1", "frame-1": "Selfie 2", "frame-2": "Selfie 3" };
const NOTICES: Record<string, string> = {
  approved: "Identidade confirmada. O cliente pode continuar no mesmo navegador.",
  retry: "Nova captura solicitada. O cliente pode enviar novas fotos no mesmo link.",
  invalid: "Confira a decisão, a confirmação e a justificativa.",
  closed: "A captura já foi revisada, venceu ou foi substituída.",
  review_incomplete: "Abra todos os arquivos da captura antes de confirmar a identidade.",
  unavailable: "Não foi possível registrar a revisão. Tente novamente.",
};

export default async function ContractIdentityReviewsPage({ searchParams }: { searchParams: Promise<{ resultado?: string }> }) {
  const { client, membership } = await requireRole(["operator"]);
  if (!operatorCan(membership.operator_role, "credit")) redirect("/acesso-negado");
  const reviewer: SupabaseClient = client;
  const [{ data, error }, params] = await Promise.all([reviewer.rpc("list_contract_identity_reviews"), searchParams]);
  const reviews = (data ?? []) as { id: string; signer_name: string; signer_cpf: string; document_type: "rg" | "cnh"; has_back: boolean; consented_at: string; store_name: string; document_ocr_available?: boolean }[];
  const showOcr = contractDocumentOcrEnabled();
  const notice = params.resultado ? NOTICES[params.resultado] : null;
  return <>
    <header className="page-heading"><h1>Identidade no aceite</h1><p>Confira o nome, o CPF e o rosto do signatário antes de registrar a decisão.</p></header>
    {notice && <p className="info-banner" role="status">{notice}</p>}
    {error ? <p className="form-error" role="alert">Não foi possível carregar a fila. Atualize a página.</p>
      : !reviews.length ? <p className="status-explainer">Nenhuma captura aguarda conferência.</p>
      : <div className="detail-grid">{reviews.map((review) => <section className="detail-card" key={review.id}>
        <h2>{review.signer_name}</h2>
        <p>{formatCpf(review.signer_cpf)} · {review.store_name} · {review.document_type.toUpperCase()}</p>
        <p className="status-explainer">Captura de {formatDateTime(review.consented_at)}. O link do cliente é válido por até 72 horas; a evidência permanece no armazenamento privado para auditoria.</p>
        <ul className="insight-list">{Object.entries(ARTIFACT_LABELS).filter(([file]) => file !== "document-back" || review.has_back).map(([file, label]) =>
          <li key={file}><a href={`/api/operador/identidade/${review.id}/${file}`} target="_blank" rel="noreferrer">{label}</a></li>,
        )}</ul>
        {showOcr && review.document_ocr_available === true && <DocumentOcrForm id={review.id} />}
        <form action={reviewContractIdentity} className="boleto-form">
          <input type="hidden" name="id" value={review.id} />
          <label className="form-field"><span>Justificativa</span><textarea name="reason" required minLength={5} maxLength={300} /></label>
          <label className="cancel-confirm"><input type="checkbox" name="attested" value="yes" /> Conferi o documento, o rosto, o nome e o CPF do signatário.</label>
          <div className="inline-actions">
            <button className="button-primary" type="submit" name="decision" value="approved">Confirmar identidade</button>
            <button className="button-secondary" type="submit" name="decision" value="retry">Pedir novas fotos</button>
          </div>
        </form>
      </section>)}</div>}
  </>;
}
