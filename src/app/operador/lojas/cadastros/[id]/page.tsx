import { ModalAction } from "@/components/modal-action";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AdminManagementHistory, type AdminHistoryEntry } from "@/components/operator/admin-management-history";
import { SignupCorrectionForm } from "@/components/operator/signup-correction-form";
import { SettingsSubmitButton } from "@/components/operator/settings-form";
import { reanalyzeStoreSignup } from "@/app/actions/admin-management";
import { approveStoreSignup, rejectStoreSignup, retryStoreSignupDocumentCleanup } from "@/app/actions/store-signup";
import { ErrorNote } from "@/components/ui";
import { requireOperatorPermission } from "@/lib/operator/context";
import { formatDateTime } from "@/lib/ui/labels";
import { SIGNUP_COLUMNS, SIGNUP_STATUS, originLabel, signupBlocks, type SignupRequest } from "../signup-data";

/** One store signup, laid out in the order the store filled it, with a single decision area at the end. */
export default async function StoreSignupReviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { client } = await requireOperatorPermission("admin");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { data: row, error } = await client.from("store_signup_requests").select(SIGNUP_COLUMNS).eq("id", id).maybeSingle();
  if (!error && !row) notFound();
  const request = row as SignupRequest | null;
  const [{ data: history }, { data: store }] = request ? await Promise.all([
    client.from("admin_management_history").select("id, entity_id, operation, reason, before_data, after_data, actor_id, created_at").eq("entity", "signup").eq("entity_id", request.id).order("created_at", { ascending: false }).limit(100),
    request.store_id ? client.from("stores").select("id, active").eq("id", request.store_id).maybeSingle() : Promise.resolve({ data: null }),
  ]) : [{ data: [] }, { data: null }];
  if (!request) return <div className="page-content"><ErrorNote retry>Não foi possível carregar o cadastro.</ErrorNote></div>;

  const data = request.data;
  const blocks = signupBlocks(data);
  const status = SIGNUP_STATUS[request.status] ?? { label: request.status, tone: "status-review" };
  const hasCard = typeof data.cnpj_card_object_path === "string";
  const storeInactive = (store as { active?: boolean } | null)?.active === false;
  const canDeleteCard = hasCard && (request.status === "rejected" || (request.status === "approved" && storeInactive));

  return <div className="page-content signup-review-page">
    <div className="page-heading"><div><p className="eyebrow">Cadastro de loja</p><h1>{String(data.name ?? "Loja")}</h1>
      <p><span className={`status-pill ${status.tone}`}>{status.label}</span> · {originLabel(request)} · enviado {formatDateTime(request.submitted_at)}{request.reviewed_at ? ` · decidido ${formatDateTime(request.reviewed_at)}` : ""}</p></div>
      <Link className="row-subtle-link" href="/operador/lojas/cadastros">Todos os cadastros</Link></div>
    {request.parent_request_id && <p className="status-explainer">Este envio corrige um cadastro anterior. <Link className="row-subtle-link" href={`/operador/lojas/cadastros/${request.parent_request_id}`}>Ver envio anterior</Link></p>}
    {request.reason && request.status !== "pending" && <p className="status-explainer">{request.status === "needs_correction" ? "Correção pedida" : request.status === "rejected" ? "Motivo da recusa" : "Observação"}: {request.reason}</p>}

    <ol className="signup-review-blocks">
      {blocks.map((block, index) => <li key={block.title} className="detail-card">
        <h2><span className="signup-review-step">{index + 1}</span>{block.title}</h2>
        <dl className="signup-review-list">{block.rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      </li>)}
      {data.person_type !== "pf" && <li className="detail-card">
        <h2><span className="signup-review-step">{blocks.length + 1}</span>Cartão CNPJ</h2>
        {hasCard ? <a className="row-subtle-link" href={`/api/operador/cadastros/${request.id}/cartao-cnpj`} target="_blank" rel="noreferrer">Abrir cartão CNPJ</a> : <p className="status-explainer">Documento não disponível{request.status === "rejected" ? " (excluído após a recusa)" : ""}.</p>}
        <p className="form-microcopy">Confira se razão social, CNPJ e situação batem com o bloco 1. O acesso ao arquivo é registrado.</p>
      </li>}
    </ol>

    {request.status === "pending" && <section className="detail-card signup-decision" aria-labelledby="signup-decision-heading">
      <h2 id="signup-decision-heading">Decisão</h2>
      <form action={approveStoreSignup} className="signup-decision-approve">
        <input type="hidden" name="request_id" value={request.id} />
        <label className="form-field"><span>Identificador da loja</span><input name="slug" defaultValue={String(data.slug ?? "")} pattern="[a-z0-9-]{2,120}" required /></label>
        <SettingsSubmitButton className="button-primary">Aprovar e criar loja</SettingsSubmitButton>
      </form>
      <p className="form-microcopy">Ao aprovar, a loja é criada e {data.responsible_email ? <strong>{String(data.responsible_email)}</strong> : "o responsável"} recebe o convite para criar a senha.</p>
      <div className="signup-decision-other">
        <SignupCorrectionForm id={request.id} />
        <ModalAction label="Recusar" title="Recusar cadastro" tone="danger">
          <form action={rejectStoreSignup} className="boleto-form">
            <input type="hidden" name="request_id" value={request.id} />
            <label>Motivo (vai no e-mail para a loja)<textarea name="reason" required minLength={3} maxLength={500} rows={3} /></label>
            <SettingsSubmitButton className="button-secondary">Recusar cadastro</SettingsSubmitButton>
          </form>
        </ModalAction>
      </div>
    </section>}

    {request.status !== "pending" && <section className="detail-card signup-decision">
      <h2>Próximos passos</h2>
      <div className="signup-decision-other">
        {request.store_id && <Link className="button-secondary" href={`/operador/lojas/${request.store_id}`}>Abrir loja</Link>}
        {(request.status === "rejected" || request.status === "needs_correction") && <SignupCorrectionForm id={request.id} />}
        {request.status === "rejected" && <ModalAction label="Reanalisar recusa" title="Reanalisar recusa"><form action={reanalyzeStoreSignup} className="boleto-form"><input type="hidden" name="id" value={request.id} /><label>Motivo<input name="reason" minLength={3} maxLength={300} required /></label><p className="form-microcopy">Cria análise nova mantendo a recusa original. Se o cartão CNPJ já foi eliminado, devolva para novo envio.</p><SettingsSubmitButton className="button-secondary">Criar nova análise</SettingsSubmitButton></form></ModalAction>}
        {canDeleteCard && <form action={retryStoreSignupDocumentCleanup}><input type="hidden" name="request_id" value={request.id} /><SettingsSubmitButton className="button-secondary">Excluir cartão CNPJ</SettingsSubmitButton></form>}
      </div>
    </section>}

    <details className="mt-3"><summary className="row-subtle-link">Histórico deste cadastro</summary><AdminManagementHistory entries={(history ?? []) as AdminHistoryEntry[]} /></details>
  </div>;
}
