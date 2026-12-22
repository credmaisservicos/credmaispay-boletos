import type { SupabaseClient } from "@supabase/supabase-js";
import { redirect } from "next/navigation";
import { Icon } from "@/components/op/icon";
import { requireRole } from "@/lib/auth/access";
import { contractDocumentOcrEnabled } from "@/lib/identity/contract-document-ocr";
import { operatorCan } from "@/lib/operator/permissions";
import { formatDateTime, waitLabel } from "@/lib/ui/labels";
import { hideCpf } from "@/lib/ui/masks";
import { reviewContractIdentity } from "./actions";
import { DocumentOcrForm } from "./document-ocr-form";

const ARTIFACTS = {
  document: "Frente do documento",
  "document-back": "Verso do documento",
  "frame-0": "Captura facial 1",
  "frame-1": "Captura facial 2",
  "frame-2": "Captura facial 3",
};
const NOTICES: Record<string, string> = {
  approved: "Identidade confirmada. O cliente pode continuar no mesmo navegador.",
  retry: "Nova captura solicitada. O cliente pode enviar novas fotos pelo mesmo link.",
  invalid: "Confira a decisão, a confirmação e a justificativa.",
  closed: "A captura já foi revisada, venceu ou foi substituída.",
  review_incomplete: "Abra todos os arquivos da captura antes de confirmar a identidade.",
  unavailable: "Não foi possível registrar a revisão. Tente novamente.",
};

type Review = {
  id: string;
  signer_name: string;
  signer_cpf: string;
  document_type: "rg" | "cnh";
  has_back: boolean;
  consented_at: string;
  store_name: string;
  document_ocr_available?: boolean;
  valid_until?: string | null;
};

export default async function ContractIdentityReviewsPage({ searchParams }: { searchParams: Promise<{ resultado?: string }> }) {
  const { client, membership } = await requireRole(["operator"]);
  if (!operatorCan(membership.operator_role, "credit")) redirect("/acesso-negado");
  const reviewer: SupabaseClient = client;
  const [{ data, error }, params] = await Promise.all([reviewer.rpc("list_contract_identity_reviews"), searchParams]);
  const reviews = (data ?? []) as Review[];
  const showOcr = contractDocumentOcrEnabled();
  const notice = params.resultado ? NOTICES[params.resultado] : null;
  const decisionForm = (review: Pick<Review, "id" | "signer_name">, decision: "approved" | "retry") => (
    <form action={reviewContractIdentity}>
      <input type="hidden" name="id" value={review.id} />
      <input type="hidden" name="decision" value={decision} />
      <label className="field">
        <span>Justificativa da decisão</span>
        <textarea
          className="input"
          name="reason"
          rows={2}
          required
          minLength={5}
          maxLength={300}
          placeholder="Registre o que foi conferido ou o que precisa ser reenviado."
        />
      </label>
      <label className="field">
        <span>
          <input type="checkbox" name="attested" value="yes" required /> Conferi documento, rosto, nome e CPF.
        </span>
      </label>
      <button className={decision === "approved" ? "btn btn-green" : "btn"} type="submit">
        {decision === "approved" ? "Confirmar identidade" : "Solicitar novas fotos"}
      </button>
    </form>
  );

  return (
    <>
      <div className="screen-head">
        <div className="titles">
          <h1>Identidade</h1>
          <div className="lede">
            Documentos e selfies que a conferência automática não conseguiu validar. Você decide: confirmar ou pedir fotos novas.
          </div>
        </div>
      </div>
      {notice && (
        <div className="card card-pad" role="status">
          {notice}
        </div>
      )}
      {error ? (
        <div className="card">
          <div className="empty">
            <h3>Não foi possível carregar a fila</h3>
            <p>Atualize a página para tentar novamente.</p>
          </div>
        </div>
      ) : reviews.length === 0 ? (
        <div className="card">
          <div className="empty">
            <div className="e-icon">
              <Icon name="checkCircle" size={26} />
            </div>
            <h3>Nenhuma identidade para conferir</h3>
            <p>Quando a conferência automática não validar um documento, ele aparece aqui para você decidir.</p>
          </div>
        </div>
      ) : (
        <div className="card">
          <div className="table-wrap">
            <table className="tbl">
              <caption className="screen-reader-only">Identidades aguardando conferência</caption>
              <thead>
                <tr>
                  <th className="check-cell">
                    <span className="screen-reader-only">Selecionar</span>
                  </th>
                  <th>Cliente</th>
                  <th>Documento</th>
                  <th>Por que caiu aqui</th>
                  <th>Prazo</th>
                  <th className="r">Ação</th>
                </tr>
              </thead>
              <tbody>
                {reviews.map((review) => {
                  const validUntil = review.valid_until && Number.isFinite(Date.parse(review.valid_until)) ? review.valid_until : null;
                  return (
                    <tr key={review.id}>
                      <td className="check-cell">
                        <input type="checkbox" name="ids" value={review.id} aria-label={`Selecionar ${review.signer_name}`} />
                      </td>
                      <td>
                        <div className="cell-main">{review.signer_name}</div>
                        <div className="cell-sub">
                          CPF {hideCpf(review.signer_cpf)} · {review.store_name} · {waitLabel(review.consented_at)}
                        </div>
                      </td>
                      <td>{review.document_type.toUpperCase()}</td>
                      <td>
                        <span className="badge b-orange">Conferência automática</span>
                        <div style={{ marginTop: 4 }}>
                          <span className="sla sla-warn">
                            <Icon name="clock" size={12} />
                            esperando {waitLabel(review.consented_at)}
                          </span>
                        </div>
                      </td>
                      <td>
                        {validUntil ? (
                          <time dateTime={validUntil}>{formatDateTime(validUntil)}</time>
                        ) : (
                          <span className="muted">Prazo indisponível</span>
                        )}
                      </td>
                      <td>
                        <div className="row-actions">
                          <details className="op-menu">
                            <summary className="btn btn-sm btn-green">Confirmar identidade</summary>
                            <div className="menu">{decisionForm(review, "approved")}</div>
                          </details>
                          <details className="op-menu">
                            <summary className="btn btn-sm">Solicitar novas fotos</summary>
                            <div className="menu">{decisionForm(review, "retry")}</div>
                          </details>
                          <details className="op-menu">
                            <summary className="btn btn-sm">
                              Mais <Icon name="chevD" size={13} />
                            </summary>
                            <div className="menu">
                              {Object.entries(ARTIFACTS)
                                .filter(([key]) => key !== "document-back" || review.has_back)
                                .map(([file, label]) => (
                                  <a key={file} href={`/api/operador/identidade/${review.id}/${file}`} target="_blank" rel="noreferrer">
                                    Abrir {label}
                                  </a>
                                ))}
                              {showOcr && review.document_ocr_available === true && <DocumentOcrForm id={review.id} />}
                            </div>
                          </details>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="table-foot">
            <span>Use o menu Mais para abrir o documento e as capturas faciais em novas abas; cada abertura é auditada.</span>
          </div>
        </div>
      )}
    </>
  );
}
