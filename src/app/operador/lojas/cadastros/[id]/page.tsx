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
import { SIGNUP_CHECKS, SIGNUP_COLUMNS, SIGNUP_STATUS, originLabel, signupBlocks, type SignupRequest } from "../signup-data";
import { readMatrixBranchPayout } from "@/lib/store/matrix-branch-signup";
import "../cadastros.css";

/** One store signup as a numbered review: the steps in the order the store filled them, a summary beside them and one decision at the end. */
export default async function StoreSignupReviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { client } = await requireOperatorPermission("admin");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { data: row, error } = await client.from("store_signup_requests").select(SIGNUP_COLUMNS).eq("id", id).maybeSingle();
  if (!error && !row) notFound();
  const request = row as SignupRequest | null;
  const [{ data: history }, { data: store }, source] = request ? await Promise.all([
    client.from("admin_management_history").select("id, entity_id, operation, reason, before_data, after_data, actor_id, created_at").eq("entity", "signup").eq("entity_id", request.id).order("created_at", { ascending: false }).limit(100),
    request.store_id ? client.from("stores").select("id, active").eq("id", request.store_id).maybeSingle() : Promise.resolve({ data: null }),
    request.matrix_parent_store_id ? client.rpc("matrix_branch_payout_preview", { p_request_id: request.id }) : null,
  ]) : [{ data: [] }, { data: null }, null];
  if (!request) return <div className="page-content"><ErrorNote retry>Não foi possível carregar o cadastro.</ErrorNote></div>;

  const data = request.data;
  const blocks = signupBlocks(data);
  const matrixBranch = Boolean(request.matrix_parent_store_id);
  const matrix = readMatrixBranchPayout(source?.data);
  const ready = !matrixBranch || Boolean(matrix?.pixLabel);
  if (matrixBranch) blocks.push({ title: "Pix da Matriz", rows: [
    ["Matriz", matrix?.name ?? "Cadastro indisponível"],
    ["Conta de recebimento", matrix?.pixLabel ?? "Indisponível para este pedido"],
    ["Ao aprovar", "A filial acompanha o Pix ativo da Matriz."],
  ] });
  const status = SIGNUP_STATUS[request.status] ?? { label: request.status, tone: "status-review" };
  const hasCard = typeof data.cnpj_card_object_path === "string" && data.cnpj_card_object_path !== "";
  const storeInactive = (store as { active?: boolean } | null)?.active === false;
  const canDeleteCard = hasCard && (request.status === "rejected" || (request.status === "approved" && storeInactive));
  const hasPix = Boolean(data.payout_pix_key);
  // An extra unit of an owner already registered files no new card: the owner is the one already reviewed.
  const showCard = data.person_type !== "pf" && request.origin !== "unit";
  const stepNames = [...blocks.map((block) => block.title), ...(showCard ? ["Cartão CNPJ"] : [])];
  const checks = SIGNUP_CHECKS.map(([label, test]) => ({ label, done: matrixBranch && label === "Pix de recebimento" ? ready : test(data) }));
  const done = checks.filter((check) => check.done).length;

  return <div className="page-content ob-page cd-review">
    <header className="ob-hello task-workspace">
      <div><p>Cadastro de loja · {originLabel(request)}</p><h1>{String(data.name ?? "Loja")}</h1></div>
      <div className="ob-acts"><span className={`status-pill ${status.tone}`}>{status.label}</span><Link className="ob-btn" href="/operador/lojas/cadastros">Todos os cadastros</Link></div>
    </header>
    {request.parent_request_id && <p className="status-explainer">Este envio corrige um cadastro anterior. <Link className="row-subtle-link" href={`/operador/lojas/cadastros/${request.parent_request_id}`}>Ver envio anterior</Link></p>}
    {request.reason && request.status !== "pending" && <p className="status-explainer">{request.status === "needs_correction" ? "Correção pedida" : request.status === "rejected" ? "Motivo da recusa" : "Observação"}: {request.reason}</p>}
    <nav className="ob-chips cd-stepnav" aria-label="Etapas do cadastro">{stepNames.map((name, index) => <a key={name} className="ob-chip" href={`#passo-${index + 1}`}><b>{index + 1}</b> {name}</a>)}<a className="ob-chip is-on" href="#decisao">{request.status === "pending" ? "Decisão" : "Próximos passos"}</a></nav>

    <div className="task-workspace">
      <div className="task-split">
        <ol className="cd-steps om-stagger">
          {blocks.map((block, index) => <li key={block.title} id={`passo-${index + 1}`} className="ob-card">
            <h2><span className="cd-step-n">{index + 1}</span>{block.title}</h2>
            <dl className="cd-dl">{block.rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
          </li>)}
          {showCard && <li id={`passo-${blocks.length + 1}`} className="ob-card">
            <h2><span className="cd-step-n">{blocks.length + 1}</span>Cartão CNPJ</h2>
            {hasCard ? <a className="ob-btn is-dark cd-open-card" href={`/api/operador/cadastros/${request.id}/cartao-cnpj`} target="_blank" rel="noreferrer">Abrir cartão CNPJ</a> : <p className="ob-quiet">Documento não disponível{request.status === "rejected" ? " (excluído após a recusa)" : ""}.</p>}
            <p className="form-microcopy">Confira se razão social, CNPJ e situação batem com o passo 1. O acesso ao arquivo é registrado.</p>
          </li>}
        </ol>

        <aside className="cd-side" id="decisao">
          <section className="ob-card" aria-labelledby="cd-summary-title">
            <h2 id="cd-summary-title">Resumo do envio</h2>
            <p className="ob-label">Enviado {formatDateTime(request.submitted_at)}{request.reviewed_at ? ` · decidido ${formatDateTime(request.reviewed_at)}` : ""}</p>
            <span className="cd-meter" role="img" aria-label={`${done} de ${SIGNUP_CHECKS.length} partes preenchidas`}><i className="om-grow" style={{ width: `${done / SIGNUP_CHECKS.length * 100}%` }} /></span>
            <ul className="cd-checks is-list">{checks.map((check) => <li key={check.label}><em className={check.done ? "is-done" : undefined}>{check.label}</em></li>)}</ul>
          </section>

          {request.status === "pending" && <section className="ob-card ob-dark" aria-labelledby="signup-decision-heading">
            <h2 id="signup-decision-heading">Decisão</h2>
            <p className="form-microcopy">Origem do cadastro: {originLabel(request)}. Foram preenchidas {done} de {SIGNUP_CHECKS.length} partes.</p>
            <form action={approveStoreSignup} className="cd-approve">
              <input type="hidden" name="request_id" value={request.id} />
              <fieldset className="cd-review-list"><legend>Antes de aprovar, confirme</legend>
                <label className="cancel-confirm"><input type="checkbox" required /> Conferi os dados da loja{showCard ? " e o cartão CNPJ" : ""}</label>
                <label className="cancel-confirm"><input type="checkbox" required /> Conferi o responsável e o e-mail que recebe o acesso</label>
                {hasPix && showCard && <label className="cancel-confirm"><input type="checkbox" name="confirmed_mei_owner" value="yes" /> Conferi no CCMEI que a empresa é MEI e o CPF do responsável é o do titular</label>}
              </fieldset>
              {hasPix && <p className="form-microcopy">A chave Pix só será ativada quando a titularidade for confirmada.</p>}
              {!ready && <p className="form-microcopy" role="alert">Confira se o responsável ainda administra a Matriz e se a conta de recebimento está ativa antes de aprovar.</p>}
              <label className="form-field"><span>Identificador da loja</span><input name="slug" defaultValue={String(data.slug ?? "")} pattern="[a-z0-9-]{2,120}" required /></label>
              <SettingsSubmitButton className="button-primary" disabled={!ready}>Aprovar e criar loja</SettingsSubmitButton>
            </form>
            {request.origin === "unit" ? <p className="form-microcopy">Ao aprovar, a unidade aparece em Minhas unidades no mesmo login do responsável.</p>
              : <p className="form-microcopy">Ao aprovar, a loja é criada e {data.responsible_email ? <strong>{String(data.responsible_email)}</strong> : "o responsável"} recebe o convite para criar a senha.</p>}
            <div className="cd-other">
              {!matrixBranch && <SignupCorrectionForm id={request.id} />}
              <ModalAction label="Recusar" title="Recusar cadastro" tone="danger">
                <form action={rejectStoreSignup} className="boleto-form">
                  <input type="hidden" name="request_id" value={request.id} />
                  <label>Motivo (vai no e-mail para a loja)<textarea name="reason" required minLength={3} maxLength={500} rows={3} /></label>
                  <SettingsSubmitButton className="button-secondary">Recusar cadastro</SettingsSubmitButton>
                </form>
              </ModalAction>
            </div>
          </section>}

          {request.status !== "pending" && <section className="ob-card ob-dark">
            <h2>Próximos passos</h2>
            <div className="cd-other">
              {request.store_id && <Link className="ob-btn is-dark" href={`/operador/lojas/${request.store_id}`}>Abrir loja</Link>}
              {matrixBranch && request.status === "rejected" && <p className="form-microcopy">O responsável pode enviar um novo pedido pelo painel da Matriz.</p>}
              {!matrixBranch && (request.status === "rejected" || request.status === "needs_correction") && <SignupCorrectionForm id={request.id} />}
              {((!matrixBranch && request.status === "rejected") || canDeleteCard) && <details><summary className="disclosure-button">Recuperação do cadastro e do documento</summary><div className="ob-acts">
              {request.status === "rejected" && <ModalAction label="Reanalisar recusa" title="Reanalisar recusa"><form action={reanalyzeStoreSignup} className="boleto-form"><input type="hidden" name="id" value={request.id} /><label>Motivo<input name="reason" minLength={3} maxLength={300} required /></label><p className="form-microcopy">Cria análise nova mantendo a recusa original. Se o cartão CNPJ já foi eliminado, devolva para novo envio.</p><SettingsSubmitButton className="button-secondary">Criar nova análise</SettingsSubmitButton></form></ModalAction>}
              {canDeleteCard && <form action={retryStoreSignupDocumentCleanup}><input type="hidden" name="request_id" value={request.id} /><SettingsSubmitButton className="button-secondary">Excluir cartão CNPJ</SettingsSubmitButton></form>}
              </div></details>}
            </div>
          </section>}

          <details className="ob-card cd-history"><summary className="row-subtle-link">Histórico deste cadastro</summary><AdminManagementHistory entries={(history ?? []) as AdminHistoryEntry[]} /></details>
        </aside>
      </div>
    </div>
  </div>;
}
