import type { SupabaseClient } from "@supabase/supabase-js";
import { redirect } from "next/navigation";
import { AdminAlert, AdminEmpty, AdminHeading, AdminMetric, AdminMetrics, AdminPanel, AdminScreen } from "@/components/operator/admin-ui";
import { requireRole } from "@/lib/auth/access";
import { contractDocumentOcrEnabled } from "@/lib/identity/contract-document-ocr";
import { operatorCan } from "@/lib/operator/permissions";
import { formatCpf, formatDateTime } from "@/lib/ui/labels";
import { reviewContractIdentity } from "./actions";
import { DocumentOcrForm } from "./document-ocr-form";

const ARTIFACTS = { document: "Frente do documento", "document-back": "Verso do documento", "frame-0": "Captura facial 1", "frame-1": "Captura facial 2", "frame-2": "Captura facial 3" };
const NOTICES: Record<string, string> = {
  approved: "Identidade confirmada. O cliente pode continuar no mesmo navegador.",
  retry: "Nova captura solicitada. O cliente pode enviar novas fotos pelo mesmo link.",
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
  return <AdminScreen>
    <AdminHeading eyebrow="Crédito · Verificação" title="Identidade no aceite" description="Confira o documento e a captura facial antes de confirmar a identidade." />
    {notice && <AdminAlert tone={params.resultado === "approved" ? "success" : params.resultado === "unavailable" || params.resultado === "invalid" ? "danger" : "info"}>{notice}</AdminAlert>}
    {!error && <AdminMetrics><AdminMetric label="Capturas aguardando conferência" value={String(reviews.length)} hint="Documentos e capturas permanecem privados" /><AdminMetric label="Validade do link" value="Até 72 horas" hint="A captura vencida não pode ser aprovada" /></AdminMetrics>}
    {error ? <AdminAlert tone="danger">Não foi possível carregar a fila. Atualize a página para tentar novamente.</AdminAlert>
      : reviews.length === 0 ? <AdminEmpty title="Nenhuma captura aguarda conferência" description="As novas capturas de identidade aparecerão aqui." />
        : <div className="a2-identity-list">{reviews.map((review) => <AdminPanel key={review.id} title={review.signer_name} description={`${formatCpf(review.signer_cpf)} · ${review.store_name} · ${review.document_type.toUpperCase()}`}>
          <p className="a2-muted">Captura recebida em {formatDateTime(review.consented_at)}. Abra cada arquivo para conferir; esse acesso é registrado.</p>
          <nav className="a2-identity-files" aria-label={`Arquivos de ${review.signer_name}`}>{Object.entries(ARTIFACTS).filter(([key]) => key !== "document-back" || review.has_back).map(([file, label]) => <a className="a2-button" key={file} href={`/api/operador/identidade/${review.id}/${file}`} target="_blank" rel="noreferrer">Abrir {label}</a>)}</nav>
          {showOcr && review.document_ocr_available === true && <DocumentOcrForm id={review.id} />}
          <form action={reviewContractIdentity} className="a2-identity-decision">
            <input type="hidden" name="id" value={review.id} />
            <label className="a2-field" htmlFor={`identity-reason-${review.id}`}><span>Justificativa da decisão</span><textarea id={`identity-reason-${review.id}`} name="reason" rows={2} required minLength={5} maxLength={300} placeholder="Registre o que foi conferido ou o que precisa ser reenviado." /></label>
            <label className="a2-check-row"><input type="checkbox" name="attested" value="yes" required /><span>Conferi o documento, o rosto, o nome e o CPF do signatário.</span></label>
            <div className="a2-form-actions"><button className="a2-button is-primary" type="submit" name="decision" value="approved">Confirmar identidade</button><button className="a2-button" type="submit" name="decision" value="retry">Solicitar novas fotos</button></div>
          </form>
        </AdminPanel>)}</div>}
  </AdminScreen>;
}
