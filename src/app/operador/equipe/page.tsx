import Link from "next/link";
import { AdminAlert, AdminBadge, AdminHeading, AdminMetric, AdminMetrics, AdminPanel, AdminScreen } from "@/components/operator/admin-ui";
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
      <AdminHeading
        eyebrow="Sistema"
        title="Equipe CredCompras"
        description="Quem opera o sistema e o que cada pessoa pode fazer. Todos consultam; as ações dependem do papel."
        actions={
          <>
            <Link className="btn" href="/operador/equipe/funcoes">
              Acessos por função
            </Link>
          </>
        }
      />
      <AdminMetrics>
        <AdminMetric label="Ativos" value={active.length} hint="Operadores com acesso" />
        <AdminMetric label="Sem 2FA" value={withoutMfa} hint="Ativação recomendada" tone={withoutMfa ? "attn" : undefined} />
        <AdminMetric label="Convites sem acesso" value={invited} hint="Ainda não entraram" />
      </AdminMetrics>
      <div className="grid-main-side">
        <AdminPanel
          title="Operadores"
          description={`${members.length} pessoa(s) neste filtro`}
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
        </AdminPanel>
        <aside>
          <AdminPanel title="Adicionar operador" description="O e-mail não pode ser de usuário de loja.">
            <TeamInviteForm key={user.id} view={view} />
          </AdminPanel>
          {reviewPanel}
        </aside>
      </div>
    </AdminScreen>
  );
}
