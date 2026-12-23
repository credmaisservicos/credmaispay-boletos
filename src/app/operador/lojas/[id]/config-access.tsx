import { saveOnboarding } from "@/app/actions/wave3";
import { reviewStoreTermsRepresentation } from "@/app/actions/store-terms-representation";
import { resendApprovedStoreInvite } from "@/app/actions/store-signup";
import { SettingsSubmitButton } from "@/components/operator/settings-form";
import Link from "next/link";
import { UserPlus } from "lucide-react";
import { inviteStoreMember, setStoreMemberActive } from "@/app/actions/applications";
import { endUserSessions } from "@/app/actions/compliance";
import { ConfirmAction } from "@/components/confirm-action";
import { formatCents, formatDateTime, formatDay } from "@/lib/ui/labels";
import { STORE_SEGMENTS } from "@/lib/store/registration";
import { formatCpf } from "@/lib/ui/labels";
import { ErrorNote } from "@/components/ui";
import { StoreOnboardingProgress } from "./onboarding-progress";
import { type StoreView, Data } from "./store-view";

export function ConfigAccess({ view }: { view: StoreView }) {
  const {
    id,
    store,
    query,
    memberships,
    registration,
    onboarding,
    training,
    terms,
    nps,
    termAcceptances,
    termProofs,
    signupInviteError,
    canAdmin,
    fmtPhone,
    fmtCnpj,
    emailById,
    userLookupFailed,
    signupInviteState,
    signupInviteEmail,
    signupInviteFeedback,
    editHref,
  } = view;
  return (
    <>
      {canAdmin && (signupInviteState || signupInviteError || query.reenvio) && (
        <section className="osd-card" id="convite-do-cadastro">
          <div className="form-panel-heading">
            <span className="form-step">
              <UserPlus size={15} />
            </span>
            <div>
              <h2>Acesso do responsável cadastrado</h2>
              {signupInviteEmail && (
                <p>
                  E-mail aprovado no cadastro <strong>{signupInviteEmail}</strong>
                </p>
              )}
            </div>
          </div>
          {query.reenvio && Object.hasOwn(signupInviteFeedback, query.reenvio) && (
            <p role="status" className="osd-muted">
              {signupInviteFeedback[query.reenvio]}
            </p>
          )}
          {signupInviteError ? (
            <ErrorNote retry>Não foi possível conferir a situação do convite.</ErrorNote>
          ) : signupInviteState === "pending" || signupInviteState === "link" ? (
            <form action={resendApprovedStoreInvite} className="osd-form">
              <input type="hidden" name="store_id" value={store.id} />
              <SettingsSubmitButton type="submit" className="a2-button is-secondary" pendingLabel="Verificando acesso…">
                {signupInviteState === "link" ? "Vincular conta do responsável" : "Reenviar convite"}
              </SettingsSubmitButton>
            </form>
          ) : (
            !query.reenvio &&
            (signupInviteState === "active" || signupInviteState === "conflict") && (
              <p className="osd-muted">{signupInviteFeedback[signupInviteState]}</p>
            )
          )}
        </section>
      )}
      <section className="osd-card">
        <div className="form-panel-heading">
          <span className="form-step">
            <UserPlus size={15} />
          </span>
          <div>
            <h2>Convidar usuário</h2>
            <p>Para alguém que já acessa outra loja, use “Acesso de usuários de outras lojas”.</p>
          </div>
        </div>
        {!canAdmin ? (
          <p className="osd-muted">Só administradores convidam usuários.</p>
        ) : !store.active ? (
          <p className="decision-reason">Ative esta loja antes de convidar usuários.</p>
        ) : (
          <form action={inviteStoreMember} className="osd-form">
            <input type="hidden" name="store_id" value={store.id} />
            <div className="form-field">
              <label htmlFor="member-email">E-mail da pessoa</label>
              <input id="member-email" name="email" type="email" required placeholder="pessoa@sualoja.com.br" />
            </div>
            <div className="form-field">
              <label htmlFor="member-role">Acesso</label>
              <select id="member-role" name="role" defaultValue="store_admin">
                <option value="store_admin">Responsável da loja</option>
                <option value="store_staff">Funcionário</option>
              </select>
            </div>
            <button className="a2-button is-primary" type="submit">
              Enviar convite
            </button>
          </form>
        )}
        <p className="osd-muted">A pessoa recebe um e-mail para criar a senha. Quem já tem conta só ganha o acesso a esta loja.</p>
      </section>

      <section className="osd-card" id="usuarios">
        <div className="panel-header !p-0 !pb-3">
          <div>
            <h2>Usuários da loja</h2>
            <p>O acesso é revogado imediatamente quando desativado.</p>
          </div>
          <span className="count-pill">{memberships?.length ?? 0}</span>
        </div>
        {userLookupFailed && <p className="decision-reason mb-3">Não foi possível consultar os e-mails dos usuários agora.</p>}
        {!memberships?.length && <p className="empty-state !py-8">Ainda não há usuários vinculados.</p>}
        <div className="member-list">
          {(memberships ?? []).map((membership) => (
            <div className="member-row member-row-has-actions" key={membership.user_id}>
              <span className="member-avatar">{(emailById.get(membership.user_id) ?? "U").slice(0, 1).toUpperCase()}</span>
              <span className="member-main">
                <strong>{emailById.get(membership.user_id) ?? membership.user_id}</strong>
                <small>{membership.role === "store_admin" ? "Responsável da loja" : "Funcionário"}</small>
              </span>
              <span
                className={`osd-status-badge ${membership.active ? "is-active" : membership.network_blocked_at ? "is-network-blocked" : "is-inactive"}`}
              >
                {membership.active ? "Ativo" : membership.network_blocked_at ? "Inativado pela matriz" : "Desativado"}
              </span>
              <div className="member-actions">
                {membership.network_blocked_at && (
                  <ConfirmAction
                    action={setStoreMemberActive}
                    hidden={{ store_id: store.id, user_id: membership.user_id, active: "false" }}
                    label="Manter bloqueado"
                    warning="O bloqueio passa a ser da CredCompras: a matriz não consegue mais reativar esta pessoa."
                    confirmLabel="Confirmo manter o bloqueio"
                  />
                )}
                {membership.active ? (
                  <ConfirmAction
                    action={setStoreMemberActive}
                    hidden={{ store_id: store.id, user_id: membership.user_id, active: "false" }}
                    label="Desativar"
                    warning="O acesso desta pessoa é bloqueado na hora."
                    confirmLabel="Confirmo a desativação"
                  />
                ) : (
                  <form action={setStoreMemberActive}>
                    <input type="hidden" name="store_id" value={store.id} />
                    <input type="hidden" name="user_id" value={membership.user_id} />
                    <input type="hidden" name="active" value="true" />
                    <button className="a2-button is-secondary !min-h-8 !px-3" type="submit">
                      Reativar
                    </button>
                  </form>
                )}
                {canAdmin && membership.active && (
                  <ConfirmAction
                    action={endUserSessions}
                    hidden={{ user_id: membership.user_id, return_to: `/operador/lojas/${store.id}` }}
                    label="Encerrar sessões"
                    warning="Desconecta a pessoa em todos os aparelhos. Ela precisa entrar de novo em até cerca de 1 hora."
                    confirmLabel="Confirmo o encerramento"
                  />
                )}
              </div>
            </div>
          ))}
        </div>
      </section>
      {registration && (
        <section className="osd-card" id="cadastro">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2>Dados cadastrais</h2>
              <p className="mt-1 text-[13px] text-muted">
                {registration.person_type === "pf" ? "Pessoa física" : "Pessoa jurídica"}
                {registration.segment
                  ? ` · ${registration.segment === "outro" ? (registration.segment_other ?? "Outro") : (STORE_SEGMENTS[registration.segment] ?? registration.segment)}`
                  : ""}
              </p>
            </div>
            {canAdmin && (
              <Link className="a2-button is-secondary" href={editHref}>
                Editar cadastro
              </Link>
            )}
          </div>
          <div className="detail-data-grid mt-3">
            <Data
              label={registration.person_type === "pf" ? "CPF do titular" : "CNPJ"}
              value={
                registration.person_type === "pf"
                  ? registration.owner_cpf
                    ? formatCpf(registration.owner_cpf)
                    : "—"
                  : registration.cnpj
                    ? fmtCnpj(registration.cnpj)
                    : "—"
              }
            />
            <Data label={registration.person_type === "pf" ? "Titular" : "Razão social"} value={registration.legal_name ?? "—"} />
            <Data label="Inscrição estadual" value={registration.state_registration ?? "—"} />
            <Data label="Início das atividades" value={registration.opening_date ? formatDay(registration.opening_date) : "—"} />
            <Data
              label="Faturamento mensal"
              value={registration.monthly_revenue_cents == null ? "—" : formatCents(Number(registration.monthly_revenue_cents))}
            />
            <Data label="Responsável" value={registration.responsible_name ?? "—"} />
            <Data label="CPF do responsável" value={registration.responsible_cpf ? formatCpf(registration.responsible_cpf) : "—"} />
            <Data label="Celular do responsável" value={fmtPhone(registration.responsible_phone)} />
            <Data label="E-mail do responsável" value={registration.responsible_email ?? "—"} />
            <Data label="Telefone da loja" value={registration.phone ?? "—"} />
            <Data label="WhatsApp" value={fmtPhone(registration.whatsapp)} />
            <Data label="E-mail da loja" value={registration.email ?? "—"} />
            <Data label="Site / Instagram" value={registration.website ?? "—"} />
            <Data
              label="Endereço"
              value={
                [registration.address_line, registration.address_number, registration.address_complement].filter(Boolean).join(", ") || "—"
              }
            />
            <Data
              label="Bairro / cidade"
              value={
                [registration.neighborhood, registration.city && `${registration.city}/${registration.state ?? ""}`]
                  .filter(Boolean)
                  .join(" · ") || "—"
              }
            />
            <Data label="CEP" value={registration.postal_code ? registration.postal_code.replace(/^(\d{5})(\d{3})$/, "$1-$2") : "—"} />
          </div>
        </section>
      )}
      <section className="osd-card" id="credenciamento">
        <h2>Credenciamento</h2>
        <p>Checklist da entrada da loja no crediário.{query.credenciamento ? " Salvo." : ""}</p>
        <StoreOnboardingProgress storeId={store.id} />
        <form action={saveOnboarding} className="osd-form">
          <input type="hidden" name="store_id" value={id} />
          {(
            [
              ["contrato", "Contrato da loja assinado"],
              ["documentos", "Documentos da loja conferidos (CNPJ, sócios)"],
              ["dados_bancarios", "Revisão manual dos dados bancários"],
              ["treinamento", "Equipe treinada"],
              ["material", "Material de divulgação entregue"],
              ["visita", "Visita à loja feita"],
            ] as const
          ).map(([key, label]) => (
            <label key={key} className="cancel-confirm">
              <input
                type="checkbox"
                name={`item_${key}`}
                value="yes"
                defaultChecked={Boolean((onboarding?.items as Record<string, boolean> | undefined)?.[key])}
              />{" "}
              {label}
            </label>
          ))}
          <textarea name="notes" rows={2} maxLength={2000} defaultValue={onboarding?.notes ?? ""} placeholder="Observações" />
          <button className="a2-button is-secondary" type="submit">
            Salvar checklist
          </button>
        </form>
        <p className="osd-muted">
          Equipe: {new Set((terms ?? []).map((row) => row.user_id)).size} aceitaram o termo ·{" "}
          {new Set((training ?? []).map((row) => row.user_id)).size} fizeram treinamento ({(training ?? []).length} módulo(s)).
          {(nps ?? []).length ? ` Satisfação (0–10): ${(nps ?? []).map((row) => row.score).join(", ")}.` : ""}
        </p>
        {query.prova === "conferida" && (
          <p className="info-banner" role="status">
            Conferência registrada.
          </p>
        )}
        {query.prova === "abrir" && <ErrorNote>Abra o arquivo antes de registrar a conferência.</ErrorNote>}
        {query.prova === "motivo" && <ErrorNote>Informe o motivo da recusa.</ErrorNote>}
        {(query.prova === "erro" || termProofs.error) && (
          <ErrorNote>Não foi possível consultar ou conferir os documentos de representação.</ErrorNote>
        )}
        {Boolean(termProofs.data?.length) && (
          <div className="mt-3">
            <h3>Poderes de representação</h3>
            {termProofs.data?.map((proof) => (
              <div className="mt-3" key={proof.id}>
                <p>
                  {proof.kind === "contrato_social" ? "Contrato social" : proof.kind === "ccmei" ? "Certificado do MEI" : "Procuração"} ·{" "}
                  {formatDateTime(proof.created_at)} ·{" "}
                  {proof.status === "pending" ? "Em conferência" : proof.status === "approved" ? "Conferido" : "Recusado"}
                </p>
                <a className="a2-button is-secondary" href={`/api/operador/lojas/poderes/${proof.id}`} target="_blank" rel="noreferrer">
                  Abrir documento
                </a>
                {proof.status === "pending" && (
                  <form action={reviewStoreTermsRepresentation} className="osd-form">
                    <input type="hidden" name="store_id" value={id} />
                    <input type="hidden" name="proof_id" value={proof.id} />
                    <div className="form-field">
                      <label htmlFor={`review-proof-${proof.id}`}>Motivo, caso recuse</label>
                      <input id={`review-proof-${proof.id}`} name="review_note" maxLength={500} />
                    </div>
                    <div className="inline-actions">
                      <SettingsSubmitButton name="decision" value="approve" className="a2-button is-primary">
                        Confirmar poderes
                      </SettingsSubmitButton>
                      <SettingsSubmitButton name="decision" value="reject" className="a2-button is-secondary">
                        Recusar documento
                      </SettingsSubmitButton>
                    </div>
                  </form>
                )}
              </div>
            ))}
          </div>
        )}
        {termAcceptances.error && <ErrorNote>Não foi possível consultar os aceites do credenciamento.</ErrorNote>}
        {Boolean(termAcceptances.data?.length) && (
          <div className="mt-3">
            <h3>Aceites recentes</h3>
            <ul className="is-list">
              {termAcceptances.data?.map((item) => (
                <li className="action-item" key={item.id}>
                  <div>
                    <strong>Versão {item.document_version}</strong>
                    <small>Aceita em {formatDateTime(item.accepted_at)}</small>
                  </div>
                  <a className="a2-button is-secondary" href={`/api/contratos-loja/${item.id}`} download>
                    Baixar PDF
                  </a>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>
    </>
  );
}
