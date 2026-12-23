import Link from "next/link";
import { notFound } from "next/navigation";
import { AdminSubmit } from "@/components/operator/admin-form-controls";
import {
  AdminAlert,
  AdminBadge,
  AdminEmpty,
  AdminHeading,
  AdminMetric,
  AdminMetrics,
  AdminPanel,
  AdminScreen,
} from "@/components/operator/admin-ui";
import { requireOperatorPermission } from "@/lib/operator/context";
import { formatDateTime } from "@/lib/ui/labels";
import { SIGNUP_CHECKS, SIGNUP_COLUMNS, SIGNUP_STATUS, originLabel, signupBlocks, type SignupRequest } from "../signup-data";
import { readMatrixBranchPayout } from "@/lib/store/matrix-branch-signup";
import { approveStoreSignup, rejectStoreSignup, retryStoreSignupDocumentCleanup } from "@/app/actions/store-signup";
import { reanalyzeStoreSignup } from "@/app/actions/admin-management";
import { ErrorNote } from "@/components/ui";
import { OperatorSignupCorrection } from "./operator-signup-correction";
import "./operator-store-signup-review.css";

export default async function StoreSignupReviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { client } = await requireOperatorPermission("admin");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { data: row, error } = await client.from("store_signup_requests").select(SIGNUP_COLUMNS).eq("id", id).maybeSingle();
  if (!error && !row) notFound();
  const request = row as SignupRequest | null;
  const [{ data: history }, { data: store }, source] = request
    ? await Promise.all([
        client
          .from("admin_management_history")
          .select("id, entity_id, operation, reason, before_data, after_data, actor_id, created_at")
          .eq("entity", "signup")
          .eq("entity_id", request.id)
          .order("created_at", { ascending: false })
          .limit(100),
        request.store_id
          ? client.from("stores").select("id, active").eq("id", request.store_id).maybeSingle()
          : Promise.resolve({ data: null }),
        request.matrix_parent_store_id ? client.rpc("matrix_branch_payout_preview", { p_request_id: request.id }) : null,
      ])
    : [{ data: [] }, { data: null }, null];
  if (!request)
    return (
      <AdminScreen>
        <ErrorNote retry>Não foi possível carregar o cadastro.</ErrorNote>
      </AdminScreen>
    );

  const data = request.data;
  const blocks = signupBlocks(data);
  const matrixBranch = Boolean(request.matrix_parent_store_id);
  const matrix = readMatrixBranchPayout(source?.data);
  const ready = !matrixBranch || Boolean(matrix?.pixLabel);
  if (matrixBranch)
    blocks.push({
      title: "Pix da matriz",
      rows: [
        ["Matriz", matrix?.name ?? "Cadastro indisponível"],
        ["Conta de recebimento", matrix?.pixLabel ?? "Indisponível para este pedido"],
        ["Ao aprovar", "A filial acompanha o Pix ativo da matriz."],
      ],
    });
  const status = SIGNUP_STATUS[request.status] ?? { label: request.status, tone: "status-review" };
  const hasCard = typeof data.cnpj_card_object_path === "string" && data.cnpj_card_object_path !== "";
  const storeInactive = (store as { active?: boolean } | null)?.active === false;
  const canDeleteCard = hasCard && (request.status === "rejected" || (request.status === "approved" && storeInactive));
  const hasPix = Boolean(data.payout_pix_key);
  const showCard = data.person_type !== "pf" && request.origin !== "unit";
  const steps = [...blocks.map((block) => block.title), ...(showCard ? ["Cartão CNPJ"] : [])];
  const checks = SIGNUP_CHECKS.map(([label, test]) => ({
    label,
    done: matrixBranch && label === "Pix de recebimento" ? ready : test(data),
  }));
  const done = checks.filter((check) => check.done).length;
  const historyEntries = (history ?? []) as { id: string; operation: string; reason: string | null; created_at: string }[];
  const tone = status.tone === "status-approved" ? "success" : status.tone === "status-declined" ? "danger" : "warning";

  return (
    <AdminScreen>
      <div className="rede-screen">
        <AdminHeading
          eyebrow={`Cadastro de loja · ${originLabel(request)}`}
          title={String(data.name ?? "Loja")}
          description={`Enviado ${formatDateTime(request.submitted_at)}${request.reviewed_at ? ` · decidido ${formatDateTime(request.reviewed_at)}` : ""}`}
          actions={
            <>
              <AdminBadge tone={tone}>{status.label}</AdminBadge>
              <Link className="btn" href="/operador/lojas/cadastros">
                Todos os cadastros
              </Link>
            </>
          }
        />
        {request.parent_request_id && (
          <AdminAlert tone="info">
            Este envio corrige um cadastro anterior.{" "}
            <Link href={`/operador/lojas/cadastros/${request.parent_request_id}`}>Abrir envio anterior</Link>
          </AdminAlert>
        )}
        {request.reason && request.status !== "pending" && (
          <AdminAlert tone={request.status === "rejected" ? "danger" : "warning"}>
            {request.status === "needs_correction"
              ? "Correção solicitada"
              : request.status === "rejected"
                ? "Motivo da recusa"
                : "Observação"}
            : {request.reason}
          </AdminAlert>
        )}
        <AdminMetrics>
          <AdminMetric
            label="Dados conferidos"
            value={`${done} de ${SIGNUP_CHECKS.length}`}
            hint="Identificação, responsável, contato, endereço e recebimento"
          />
          <AdminMetric label="Origem" value={originLabel(request)} hint={`Enviado em ${formatDateTime(request.submitted_at)}`} />
          <AdminMetric
            label="Situação"
            value={status.label}
            hint={request.reviewed_at ? `Decisão em ${formatDateTime(request.reviewed_at)}` : "Aguardando decisão do operador"}
          />
        </AdminMetrics>
        <nav className="osr-review-nav" aria-label="Seções do cadastro">
          {steps.map((name, index) => (
            <a key={name} href={`#passo-${index + 1}`}>
              <b>{index + 1}</b>
              {name}
            </a>
          ))}
          <a href="#decisao">{request.status === "pending" ? "Decisão" : "Próximos passos"}</a>
        </nav>
        <div className="osr-review-layout">
          <main className="osr-review-data">
            {blocks.map((block, index) => (
              <AdminPanel key={block.title} title={`${index + 1}. ${block.title}`} className="osr-review-block">
                <dl className="osr-review-values">
                  {block.rows.map(([label, value]) => (
                    <div key={label}>
                      <dt>{label}</dt>
                      <dd>{value}</dd>
                    </div>
                  ))}
                </dl>
              </AdminPanel>
            ))}
            {showCard && (
              <AdminPanel
                title={`${blocks.length + 1}. Cartão CNPJ`}
                description="A abertura do documento é registrada para auditoria."
                className="osr-review-block"
              >
                {hasCard ? (
                  <a
                    className="a2-button is-secondary"
                    href={`/api/operador/cadastros/${request.id}/cartao-cnpj`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Abrir documento privado
                  </a>
                ) : (
                  <AdminAlert tone="warning">
                    Documento não disponível{request.status === "rejected" ? "; removido após a recusa." : "."}
                  </AdminAlert>
                )}
                <p className="osr-review-hint">Confira se razão social, CNPJ e situação correspondem aos dados informados.</p>
              </AdminPanel>
            )}
          </main>
          <aside className="osr-review-decision" id="decisao">
            <AdminPanel title="Conferência" description={`Dados completos: ${done}/${SIGNUP_CHECKS.length}`}>
              <div className="osr-checklist">
                {checks.map((item) => (
                  <div key={item.label}>
                    <span className={item.done ? "is-done" : "is-missing"} aria-hidden="true">
                      {item.done ? "✓" : "–"}
                    </span>
                    {item.label}
                  </div>
                ))}
              </div>
            </AdminPanel>
            {request.status === "pending" && (
              <AdminPanel title="Registrar decisão" description={`Origem: ${originLabel(request)}.`} className="osr-approve-panel">
                {!ready && (
                  <AdminAlert tone="danger">
                    Não é possível aprovar enquanto a conta de recebimento da matriz estiver indisponível.
                  </AdminAlert>
                )}
                <form action={approveStoreSignup} className="osr-approve-form">
                  <input type="hidden" name="request_id" value={request.id} />
                  <fieldset>
                    <legend>Confirme antes de aprovar</legend>
                    <label>
                      <input type="checkbox" required /> Conferi os dados da loja{showCard ? " e o cartão CNPJ" : ""}
                    </label>
                    <label>
                      <input type="checkbox" required /> Conferi o responsável e o e-mail de acesso
                    </label>
                    {hasPix && showCard && (
                      <label>
                        <input type="checkbox" name="confirmed_mei_owner" value="yes" /> Confirmei no CCMEI o vínculo do CPF à empresa MEI
                      </label>
                    )}
                  </fieldset>
                  {hasPix && <p className="osr-review-hint">A chave Pix será ativada somente após confirmação de titularidade.</p>}
                  <label className="osr-review-field">
                    Identificador da loja
                    <input name="slug" defaultValue={String(data.slug ?? "")} pattern="[a-z0-9-]{2,120}" required />
                  </label>
                  <AdminSubmit className="is-primary" disabled={!ready} pendingLabel="Aprovando…">
                    Aprovar e criar loja
                  </AdminSubmit>
                </form>
                <p className="osr-review-hint">
                  {request.origin === "unit"
                    ? "A unidade será vinculada ao acesso existente do responsável."
                    : `O responsável ${data.responsible_email ? String(data.responsible_email) : "informado"} receberá o convite para criar a senha.`}
                </p>
                <div className="osr-review-actions">
                  {!matrixBranch && <OperatorSignupCorrection id={request.id} />}
                  <details>
                    <summary className="a2-button is-secondary">Recusar cadastro</summary>
                    <form action={rejectStoreSignup} className="osr-approve-form">
                      <input type="hidden" name="request_id" value={request.id} />
                      <label className="osr-review-field">
                        Motivo enviado à loja
                        <textarea name="reason" required minLength={3} maxLength={500} rows={3} />
                      </label>
                      <AdminSubmit className="is-secondary">Recusar</AdminSubmit>
                    </form>
                  </details>
                </div>
              </AdminPanel>
            )}
            {request.status !== "pending" && (
              <AdminPanel title="Próximos passos">
                {request.store_id && (
                  <Link className="a2-button is-primary" href={`/operador/lojas/${request.store_id}`}>
                    Abrir ficha da loja
                  </Link>
                )}
                {matrixBranch && request.status === "rejected" && (
                  <p className="osr-review-hint">O responsável pode enviar um novo pedido pelo painel da matriz.</p>
                )}
                {!matrixBranch && (request.status === "rejected" || request.status === "needs_correction") && (
                  <OperatorSignupCorrection id={request.id} />
                )}
                {((!matrixBranch && request.status === "rejected") || canDeleteCard) && (
                  <details>
                    <summary className="a2-button is-secondary">Recuperar cadastro ou documento</summary>
                    <div className="osr-review-actions">
                      {request.status === "rejected" && (
                        <form action={reanalyzeStoreSignup} className="osr-approve-form">
                          <input type="hidden" name="id" value={request.id} />
                          <label className="osr-review-field">
                            Motivo da nova análise
                            <input name="reason" minLength={3} maxLength={300} required />
                          </label>
                          <p className="osr-review-hint">A recusa original permanece no histórico.</p>
                          <AdminSubmit className="is-secondary">Criar nova análise</AdminSubmit>
                        </form>
                      )}
                      {canDeleteCard && (
                        <form action={retryStoreSignupDocumentCleanup}>
                          <input type="hidden" name="request_id" value={request.id} />
                          <AdminSubmit className="is-secondary">Excluir cartão CNPJ</AdminSubmit>
                        </form>
                      )}
                    </div>
                  </details>
                )}
              </AdminPanel>
            )}
            <AdminPanel title="Histórico de análise" description="Registro das ações e motivos associados a este cadastro.">
              {historyEntries.length ? (
                <ol className="osr-history">
                  {historyEntries.map((entry) => (
                    <li key={entry.id}>
                      <div>
                        <strong>{entry.operation}</strong>
                        <time>{formatDateTime(entry.created_at)}</time>
                      </div>
                      {entry.reason && <p>{entry.reason}</p>}
                    </li>
                  ))}
                </ol>
              ) : (
                <AdminEmpty title="Sem alterações registradas" />
              )}
            </AdminPanel>
          </aside>
        </div>
      </div>
    </AdminScreen>
  );
}
