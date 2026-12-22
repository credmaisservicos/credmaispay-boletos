import Link from "next/link";
import { AdminAlert, AdminBadge, AdminPanel, AdminScreen } from "@/components/operator/admin-ui";
import { AdminSubmit } from "@/components/operator/admin-form-controls";
import { TeamInviteForm } from "./team-invite-form";
import { setOperatorAccess } from "@/app/actions/operator-team";
import { recordAccessReview } from "@/app/actions/access-review";
import { resetUserMfa } from "@/app/actions/improvements";
import { endUserSessions } from "@/app/actions/compliance";
import { loadAccessReview } from "@/lib/access-review";
import { requireOperatorPermission } from "@/lib/operator/context";
import { OPERATOR_ROLE_LABELS, type OperatorRole } from "@/lib/operator/permissions";
import { formatDateTime } from "@/lib/ui/labels";
import "./operator-team.css";
import { ProtoCard, ProtoHead, ProtoMetric } from "@/components/op/proto-primitives";
const MESSAGES: Record<string, string> = {
  dados: "Confira o e-mail e o papel escolhido.",
  configuracao: "Convites não estão disponíveis no momento.",
  envio: "Não foi possível enviar o convite por e-mail. Tente novamente.",
  convite: "Não foi possível adicionar esta pessoa.",
  loja: "Este e-mail já é usuário de uma loja. Use outro e-mail para o operador.",
  "ultimo-admin": "É preciso manter pelo menos um administrador ativo.",
  sessoes: "Não foi possível encerrar as sessões.",
  alterar: "Não foi possível alterar o acesso.",
  "2fa": "Não foi possível redefinir a verificação em duas etapas. Tente de novo.",
};

type Member = {
  user_id: string;
  email: string;
  operator_role: OperatorRole;
  active: boolean;
  last_sign_in_at: string | null;
  mfa_enabled: boolean;
  created_at: string;
};
type Session = { created_at: string; refreshed_at: string | null; ip: string | null; user_agent: string | null };

function actionDisclosure(
  action: (data: FormData) => Promise<void>,
  hidden: Record<string, string>,
  label: string,
  warning: string,
  confirmLabel: string,
) {
  return (
    <details className="eq2-action-disclosure">
      <summary className="btn btn-sm">{label}</summary>
      <form action={action} className="eq2-confirm-form">
        {Object.entries(hidden).map(([name, value]) => (
          <input key={name} type="hidden" name={name} value={value} />
        ))}
        <p>{warning}</p>
        <label className="eq2-confirm-label">
          <input type="checkbox" name="confirm" value="yes" required /> {confirmLabel}
        </label>
        <AdminSubmit className="is-danger" pendingLabel="Confirmando…">
          Confirmar
        </AdminSubmit>
      </form>
    </details>
  );
}

/** Admin-only team management: permissions, invitations, MFA and session controls stay server-authorized. */
export default async function OperatorTeamPage({
  searchParams,
}: {
  searchParams: Promise<{
    erro?: string;
    convite?: string;
    atualizado?: string;
    "2fa"?: string;
    sessoes?: string;
    filtro?: string;
    revisao?: string;
  }>;
}) {
  const { client, user } = await requireOperatorPermission("admin");
  const [{ data }, params, review] = await Promise.all([client.rpc("operator_team"), searchParams, loadAccessReview(client, "operator")]);
  const all = (data ?? []) as Member[];
  const view = params.filtro === "ativos" || params.filtro === "desativados" ? params.filtro : "todos";
  const members = view === "todos" ? all : all.filter((member) => member.active === (view === "ativos"));
  // Recent sessions per operator (admin-only function): when, approximate IP and browser.
  const sessions = new Map(
    await Promise.all(
      members.map(async (member) => {
        const { data: rows, error: sessionsError } = await client.rpc("user_recent_sessions", { p_user_id: member.user_id });
        return [member.user_id, sessionsError ? null : ((rows ?? []) as Session[])] as const;
      }),
    ),
  );
  const active = all.filter((member) => member.active);
  const withoutMfa = active.filter((member) => !member.mfa_enabled).length;
  const invited = active.filter((member) => !member.last_sign_in_at).length;
  const roleEntries = Object.entries(OPERATOR_ROLE_LABELS) as [OperatorRole, string][];

  const reviewPanel = (
    <AdminPanel title="Revisar acessos" description="Confira a equipe e os papéis a cada 90 dias." className="eq2-review-panel">
      {params.revisao === "ok" && <AdminAlert tone="success">Revisão registrada.</AdminAlert>}
      {params.revisao === "erro" && <AdminAlert tone="danger">Não foi possível registrar a revisão. Tente de novo.</AdminAlert>}
      {!review ? (
        <AdminAlert tone="warning">Não foi possível consultar a última revisão.</AdminAlert>
      ) : (
        <>
          <p className="eq2-copy">
            {review.reviewed_at && review.due_at
              ? `Última revisão em ${formatDateTime(review.reviewed_at)}. Próxima em ${formatDateTime(review.due_at)}.`
              : "A primeira revisão está pendente."}
          </p>
          {review.due && <AdminBadge tone="warning">Revisão pendente</AdminBadge>}
          <form action={recordAccessReview} className="eq2-review-form">
            <input type="hidden" name="area" value="operator" />
            <label className="eq2-confirm-label">
              <input type="checkbox" name="confirm" value="yes" required /> Conferi quem tem acesso e os papéis da equipe
            </label>
            <AdminSubmit className="is-secondary" pendingLabel="Registrando…">
              Registrar revisão
            </AdminSubmit>
          </form>
        </>
      )}
    </AdminPanel>
  );

  return (
    <AdminScreen>
      {params.convite && (
        <AdminAlert tone="success">Operador adicionado. Quem ainda não tinha conta recebe um e-mail para criar a senha.</AdminAlert>
      )}
      {params.atualizado && <AdminAlert tone="success">Acesso atualizado.</AdminAlert>}
      {params["2fa"] && <AdminAlert tone="success">Verificação em duas etapas redefinida.</AdminAlert>}
      {params.sessoes && <AdminAlert tone="success">Sessões encerradas. A pessoa precisa entrar de novo.</AdminAlert>}
      {params.erro && (
        <AdminAlert tone="danger">{MESSAGES[params.erro] ?? "Não foi possível concluir. Confira os dados e tente de novo."}</AdminAlert>
      )}
      <ProtoHead
        eyebrow="Sistema"
        title="Equipe CredCompras"
        lede="Quem opera o sistema e o que cada pessoa pode fazer. Todos consultam; as ações dependem do papel."
        actions={
          <>
            <Link className="btn" href="/operador/equipe/funcoes">
              Acessos por função
            </Link>
          </>
        }
      />
      <div className="metrics">
        <ProtoMetric label="Ativos" value={active.length} note="Operadores com acesso" />
        <ProtoMetric label="Sem 2FA" value={withoutMfa} note="Ativação recomendada" tone={withoutMfa ? "attn" : undefined} />
        <ProtoMetric label="Convites sem acesso" value={invited} note="Ainda não entraram" />
      </div>
      <div className="grid-main-side">
        <ProtoCard
          title="Operadores"
          subtitle={`${members.length} pessoa(s) neste filtro`}
          actions={
            <nav className="tabs" aria-label="Filtrar operadores">
              <Link className={view === "ativos" ? "tab active" : "tab"} href="/operador/equipe?filtro=ativos">
                Ativos <span>{all.filter((member) => member.active).length}</span>
              </Link>
              <Link className={view === "desativados" ? "tab active" : "tab"} href="/operador/equipe?filtro=desativados">
                Desativados <span>{all.filter((member) => !member.active).length}</span>
              </Link>
              <Link className={view === "todos" ? "tab active" : "tab"} href="/operador/equipe?filtro=todos">
                Todos <span>{all.length}</span>
              </Link>
            </nav>
          }
        >
          <div className="table-wrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Conta</th>
                  <th>Papel</th>
                  <th>2FA</th>
                  <th>Último acesso</th>
                  <th>Ação</th>
                </tr>
              </thead>
              <tbody>
                {members.map((member) => (
                  <tr key={member.user_id}>
                    <td className="cell-main">
                      {member.email}
                      {member.user_id === user.id ? " (você)" : ""}
                    </td>
                    <td>{OPERATOR_ROLE_LABELS[member.operator_role] ?? member.operator_role}</td>
                    <td>
                      {member.mfa_enabled ? (
                        <AdminBadge tone="success">Ativa</AdminBadge>
                      ) : (
                        <AdminBadge tone="warning">Pendente</AdminBadge>
                      )}
                    </td>
                    <td>{member.last_sign_in_at ? formatDateTime(member.last_sign_in_at) : "Ainda não entrou"}</td>
                    <td>
                      {member.user_id === user.id ? (
                        "—"
                      ) : (
                        <details className="op-menu">
                          <summary className="btn btn-sm">Mais</summary>
                          <div className="menu">
                            <details>
                              <summary>Alterar papel</summary>
                              <form action={setOperatorAccess}>
                                <input type="hidden" name="user_id" value={member.user_id} />
                                <input type="hidden" name="active" value={String(member.active)} />
                                <select name="operator_role" defaultValue={member.operator_role}>
                                  {roleEntries.map(([value, label]) => (
                                    <option key={value} value={value}>
                                      {label}
                                    </option>
                                  ))}
                                </select>
                                <AdminSubmit>Salvar papel</AdminSubmit>
                              </form>
                            </details>
                            <div className="menu-sep" />
                            {actionDisclosure(
                              setOperatorAccess,
                              { user_id: member.user_id, operator_role: member.operator_role, active: String(!member.active) },
                              member.active ? "Desativar acesso" : "Reativar acesso",
                              member.active
                                ? `A pessoa ${member.email} perderá o acesso ao painel; o histórico será preservado.`
                                : `A pessoa ${member.email} recuperará o acesso ao painel.`,
                              member.active ? "Confirmo desativar o acesso" : "Confirmo reativar o acesso",
                            )}
                            {member.mfa_enabled &&
                              actionDisclosure(
                                resetUserMfa,
                                { user_id: member.user_id, return_to: "/operador/equipe" },
                                "Redefinir 2FA",
                                `A 2FA de ${member.email} será removida até uma nova ativação.`,
                                "Confirmo a redefinição",
                              )}
                            {(sessions.get(member.user_id) ?? []).length > 0 &&
                              actionDisclosure(
                                endUserSessions,
                                { user_id: member.user_id, return_to: "/operador/equipe" },
                                "Encerrar sessões",
                                `Encerra as sessões de ${member.email} em todos os aparelhos.`,
                                "Confirmo o encerramento",
                              )}
                          </div>
                        </details>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </ProtoCard>
        <aside>
          <ProtoCard title="Adicionar operador" subtitle="O e-mail não pode ser de usuário de loja.">
            <TeamInviteForm key={user.id} view={view} />
          </ProtoCard>
          {reviewPanel}
        </aside>
      </div>
    </AdminScreen>
  );
  /* legacy body retained below for the action/query migration
  return <AdminScreen>
    <SettingsScreenHead eyebrow="Sistema" title="Equipe CredCompras" description="Quem opera o sistema e o que cada pessoa pode fazer. Todos consultam; as ações dependem do papel." actions={<div className="eq2-heading-actions"><Link className="btn btn-soft-blue" href="/operador/equipe/cobranca">Produtividade e prazos</Link><Link className="btn btn-soft-blue" href="/operador/equipe/funcoes">Acessos por função</Link></div>} />
    {params.convite && <AdminAlert tone="success">Operador adicionado. Quem ainda não tinha conta recebe um e-mail para criar a senha.</AdminAlert>}
    {params.atualizado && <AdminAlert tone="success">Acesso atualizado.</AdminAlert>}
    {params["2fa"] && <AdminAlert tone="success">Verificação em duas etapas redefinida. A pessoa entra só com a senha e deve ativar a 2FA de novo em Minha conta.</AdminAlert>}
    {params.sessoes && <AdminAlert tone="success">Sessões encerradas. A pessoa precisa entrar de novo em até cerca de 1 hora (o acesso já aberto vale até expirar).</AdminAlert>}
    {params.erro && <AdminAlert tone="danger">{MESSAGES[params.erro] ?? "Não foi possível concluir. Confira os dados e tente de novo; se continuar, atualize a página."}</AdminAlert>}
    {error && <AdminAlert tone="danger">Não foi possível carregar a equipe.</AdminAlert>}
    {reviewPanel}
    <div className="metrics">
      <AdminMetric label="Ativos" value={active.length} hint="Operadores com acesso" />
      <AdminMetric label="Sem 2FA" value={withoutMfa} hint={mfaRequired ? "A plataforma exige 2FA" : "Ativação recomendada"} />
      <AdminMetric label="Convites sem acesso" value={invited} hint="Ainda não entraram" />
    </div>
    <div className="eq2-layout">
      <AdminPanel title="Operadores" description={`${members.length} pessoa(s) neste filtro`} className="eq2-people-panel" actions={<nav className="eq2-filter-tabs" aria-label="Filtrar operadores"><Link href="/operador/equipe?filtro=ativos" aria-current={view === "ativos" ? "page" : undefined}>Ativos <span>{all.filter((member) => member.active).length}</span></Link><Link href="/operador/equipe?filtro=desativados" aria-current={view === "desativados" ? "page" : undefined}>Desativados <span>{all.filter((member) => !member.active).length}</span></Link><Link href="/operador/equipe?filtro=todos" aria-current={view === "todos" ? "page" : undefined}>Todos <span>{all.length}</span></Link></nav>}>
        {members.length === 0 && !error ? <AdminEmpty title="Nenhuma pessoa neste filtro" description="Adicione um operador ao lado ou altere o filtro." /> : <ul className="eq2-member-list">{members.map((member) => {
          const self = member.user_id === user.id;
          const recent = sessions.get(member.user_id) ?? null;
          return <li key={member.user_id} className={`eq2-member${member.active ? "" : " is-off"}`}>
            <header className="eq2-member-heading"><div className="eq2-member-identity"><span className="eq2-avatar" aria-hidden="true">{member.email.slice(0, 1).toUpperCase()}</span><div><strong>{member.email}{self ? " (você)" : ""}</strong><p>{OPERATOR_ROLE_LABELS[member.operator_role] ?? member.operator_role} · {member.active ? "ativo" : "desativado"} · {member.last_sign_in_at ? `último acesso ${formatDateTime(member.last_sign_in_at)}` : "ainda não entrou"}</p></div></div><AdminBadge tone={member.mfa_enabled ? "success" : mfaRequired && member.active ? "danger" : "warning"}>{member.mfa_enabled ? "2FA ativa" : "Sem 2FA"}</AdminBadge></header>
            {!member.mfa_enabled && <p className="eq2-member-note">{mfaRequired ? "A plataforma exige 2FA: sem ela a pessoa não acessa o painel." : "Peça que a pessoa ative a 2FA em Minha conta."}</p>}
            {recent === null && <p className="eq2-member-note">Acessos recentes indisponíveis.</p>}
            {recent && recent.length > 0 && <details className="eq2-sessions"><summary>Acessos recentes ({recent.length})</summary><ul>{recent.map((session, index) => <li key={`${session.created_at}-${index}`}>{formatDateTime(session.created_at)} · {browser(session.user_agent)}{session.ip ? ` · IP ${session.ip}` : ""}</li>)}</ul></details>}
            {!self && <div className="eq2-member-actions">
              <details className="eq2-action-disclosure"><summary className="a2-button is-secondary">Alterar papel</summary><form action={setOperatorAccess} className="eq2-action-form"><input type="hidden" name="user_id" value={member.user_id} /><input type="hidden" name="active" value={String(member.active)} /><label className="a2-field">Novo papel<select name="operator_role" defaultValue={member.operator_role}>{roleEntries.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><p className="eq2-action-help">A mudança afeta as permissões no próximo acesso e fica na auditoria.</p><label className="eq2-confirm-label"><input type="checkbox" required /> Confirmo a mudança de papel.</label><AdminSubmit className="is-primary" pendingLabel="Salvando…">Salvar papel</AdminSubmit></form></details>
              {!member.active && <form action={setOperatorAccess} className="eq2-inline-form"><input type="hidden" name="user_id" value={member.user_id} /><input type="hidden" name="operator_role" value={member.operator_role} /><input type="hidden" name="active" value="true" /><AdminSubmit className="is-secondary" pendingLabel="Reativando…">Reativar acesso</AdminSubmit></form>}
              {member.active && <>{actionDisclosure(setOperatorAccess, { user_id: member.user_id, operator_role: member.operator_role, active: "false" }, member.last_sign_in_at ? "Desativar acesso" : "Cancelar convite", member.last_sign_in_at ? "A pessoa perde o acesso ao painel ao salvar. O histórico é preservado e você pode reativar depois." : "Desativa o acesso deste convite. O histórico é preservado e o link de e-mail não concede acesso ao painel.", member.last_sign_in_at ? "Confirmo desativar o acesso" : "Confirmo cancelar o convite")}</>}
              {member.mfa_enabled && actionDisclosure(resetUserMfa, { user_id: member.user_id, return_to: "/operador/equipe" }, "Redefinir 2FA", `Confirme a identidade de ${member.email} antes de redefinir. A 2FA desta conta será removida até uma nova ativação. A ação fica na auditoria.`, "Confirmo a redefinição")}
              {recent && recent.length > 0 && actionDisclosure(endUserSessions, { user_id: member.user_id, return_to: "/operador/equipe" }, "Encerrar sessões", `Encerra as sessões de ${member.email} em todos os aparelhos. O acesso já aberto pode valer até expirar, em cerca de 1 hora.`, "Confirmo o encerramento")}
            </div>}
          </li>;
        })}</ul>}
      </AdminPanel>
      <aside className="eq2-side">
        <AdminPanel title="Adicionar operador" description="O e-mail não pode ser de usuário de loja." className="eq2-invite-panel"><TeamInviteForm key={user.id} view={view} /><p className="eq2-copy">Peça que cada operador ative a 2FA em Minha conta.</p></AdminPanel>
        <AdminPanel title="O que cada papel faz" description="As permissões efetivas permanecem definidas no servidor." className="eq2-roles-panel"><dl className="eq2-roles">{roleEntries.map(([role, label]) => <div key={role}><dt>{label}<span>{all.filter((member) => member.active && member.operator_role === role).length} ativo(s)</span></dt><dd><ul>{ROLE_CAPABILITIES[role].can.map((item) => <li key={item} className="is-can">{item}</li>)}{ROLE_CAPABILITIES[role].cannot.map((item) => <li key={item} className="is-cannot">Não: {item.toLowerCase()}</li>)}</ul></dd></div>)}</dl></AdminPanel>
      </aside>
    </div>
  </AdminScreen>;
  */
}
