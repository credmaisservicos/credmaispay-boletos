import Link from "next/link";
import { endUserSessions } from "@/app/actions/compliance";
import {
  AdminAlert,
  AdminBadge,
  AdminHeading,
  AdminMetric,
  AdminMetrics,
  AdminPanel,
  AdminScreen,
  AdminTable,
} from "@/components/operator/admin-ui";
import { AdminConfirmFormButton } from "@/components/operator/admin-settings-history-controls";
import { requireOperator } from "@/lib/operator/context";
import { formatDateTime } from "@/lib/ui/labels";
import { OPERATOR_ROLE_LABELS, operatorCan, type OperatorRole } from "@/lib/operator/permissions";

const SECURITY_TYPES: Record<string, string> = {
  "settings.changed": "Configuração alterada",
  "sessions.ended": "Sessões encerradas",
  "password.reset_requested": "Link de nova senha enviado",
  "lgpd.anonymized": "Dados anonimizados (LGPD)",
};
const AUDIT_TYPES: Record<string, string> = {
  "installment.paid_manual": "Baixa manual",
  "installment.cancelled": "Parcela cancelada",
  "installment.written_off": "Baixa como perda",
  "store.fees_changed": "Condições da loja alteradas",
};
const TYPES = { ...SECURITY_TYPES, ...AUDIT_TYPES };
const LIMIT = 200;
type TeamMember = {
  user_id: string;
  email: string;
  operator_role: OperatorRole;
  active: boolean;
  last_sign_in_at: string | null;
  mfa_enabled: boolean;
};
type Row = {
  id: string;
  created_at: string;
  actor_id: string | null;
  event_type: string;
  store_id: string | null;
  application_id?: string | null;
  target_user_id?: string | null;
  details: Record<string, unknown> | null;
};
export default async function OperatorSecurityPage({
  searchParams,
}: {
  searchParams: Promise<{ tipo?: string; sessoes?: string; erro?: string }>;
}) {
  const { client, user, membership: membershipValue } = await requireOperator();
  const membership = { ...membershipValue, operator_role: membershipValue.operator_role ?? ("viewer" as OperatorRole) };
  const params = await searchParams;
  const type = params.tipo && TYPES[params.tipo] ? params.tipo : "";
  const wantsSecurity = !type || Boolean(SECURITY_TYPES[type]);
  const wantsAudit = !type || Boolean(AUDIT_TYPES[type]);
  const [security, audit, { data: team, error: teamError }, { data: platform }] = await Promise.all([
    wantsSecurity
      ? client
          .from("security_events")
          .select("id, created_at, actor_id, event_type, store_id, target_user_id, details")
          .in("event_type", type ? [type] : Object.keys(SECURITY_TYPES))
          .order("created_at", { ascending: false })
          .limit(LIMIT)
      : Promise.resolve({ data: [], error: null }),
    wantsAudit
      ? client
          .from("audit_events")
          .select("id, created_at, actor_id, event_type, store_id, application_id, details")
          .in("event_type", type ? [type] : Object.keys(AUDIT_TYPES))
          .order("created_at", { ascending: false })
          .limit(LIMIT)
      : Promise.resolve({ data: [], error: null }),
    client.rpc("operator_team"),
    client.from("platform_settings").select("require_operator_mfa").eq("singleton", true).maybeSingle(),
  ]);
  const rows = [...((security.data ?? []) as Row[]), ...((audit.data ?? []) as Row[])]
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .slice(0, LIMIT);
  const emailById = new Map(((team ?? []) as { user_id: string; email: string }[]).map((member) => [member.user_id, member.email]));
  const who = (id: string | null | undefined) => (!id ? "Sistema / banco" : (emailById.get(id) ?? `Usuário …${id.slice(-6)}`));
  const hrefFor = (key: string) => (key ? `/operador/seguranca?tipo=${encodeURIComponent(key)}` : "/operador/seguranca");
  const admin = operatorCan(membership.operator_role, "admin");
  const members = (team ?? []) as TeamMember[];
  const active = members
    .filter((member) => member.active)
    .sort((a, b) => Number(a.mfa_enabled) - Number(b.mfa_enabled) || (b.last_sign_in_at ?? "").localeCompare(a.last_sign_in_at ?? ""));
  const withoutMfa = active.filter((member) => !member.mfa_enabled);
  const neverSignedIn = active.filter((member) => !member.last_sign_in_at);
  const mfaRequired = Boolean(platform?.require_operator_mfa);
  const sessions = new Map(
    admin
      ? await Promise.all(
          active.map(async (member) => {
            const { data: list, error } = await client.rpc("user_recent_sessions", { p_user_id: member.user_id });
            return [member.user_id, error ? null : ((list ?? []) as unknown[]).length] as const;
          }),
        )
      : [],
  );
  // eslint-disable-next-line react-hooks/purity -- one read per request: the page is dynamic
  const dayAgo = Date.now() - 86_400_000;
  const last24h = rows.filter((row) => Date.parse(row.created_at) >= dayAgo).length;
  const eventTypes = Object.entries(TYPES);
  const selectedType = type || "todos";

  return (
    <AdminScreen>
      {params.sessoes && <AdminAlert tone="success">Sessões encerradas. A pessoa precisará entrar novamente.</AdminAlert>}
      {params.erro && <AdminAlert tone="danger">Não foi possível encerrar as sessões. Atualize a página e tente novamente.</AdminAlert>}
      <AdminHeading
        title="Segurança"
        description="Sua conta é a única do painel: sessões abertas, verificação em duas etapas e proteções dos dados."
        actions={
          <>
            <Link className="btn" href="/operador/auditoria">
              Auditoria completa
            </Link>
            {admin && (
              <Link className="btn btn-primary" href="/operador/equipe">
                Gerenciar equipe
              </Link>
            )}
          </>
        }
      />
      <div className="grid-2">
        <AdminPanel title="Sua conta">
          <dl className="a2-account-facts">
            <div>
              <dt>Nome</dt>
              <dd>{user.email ?? "—"}</dd>
            </div>
            <div>
              <dt>Acesso</dt>
              <dd>{OPERATOR_ROLE_LABELS[membership.operator_role] ?? membership.operator_role}</dd>
            </div>
            <div>
              <dt>Último login</dt>
              <dd>{user.last_sign_in_at ? formatDateTime(user.last_sign_in_at) : "Indisponível"}</dd>
            </div>
          </dl>
        </AdminPanel>
        <AdminPanel title="Proteções">
          <div className="task-list">
            <div className="task-row">
              <span className="task-body">
                <strong className="task-title">Verificação em duas etapas</strong>
                <span className="task-sub">Código no celular a cada login novo</span>
              </span>
              <AdminBadge tone={user.factors?.length ? "success" : "warning"}>{user.factors?.length ? "Ativa" : "Desativada"}</AdminBadge>
            </div>
            <div className="task-row">
              <span className="task-body">
                <strong className="task-title">Documentos por link assinado</strong>
                <span className="task-sub">Com registro de acesso na auditoria</span>
              </span>
              <AdminBadge tone="success">Ativa</AdminBadge>
            </div>
          </div>
        </AdminPanel>
      </div>
      <AdminMetrics>
        <AdminMetric
          label="Equipe ativa com 2FA"
          value={teamError ? "Indisponível" : `${active.length - withoutMfa.length} de ${active.length}`}
          hint={mfaRequired ? "Obrigatória para operadores" : "Opcional para operadores"}
        />
        <AdminMetric label="Eventos sensíveis em 24 h" value={String(last24h)} hint="Consulte a auditoria" />
        <AdminMetric
          label="Sem 2FA"
          value={teamError ? "—" : String(withoutMfa.length)}
          hint="Contas ativas"
          tone={withoutMfa.length ? "attn" : undefined}
        />
        <AdminMetric
          label="Convites sem acesso"
          value={teamError ? "—" : String(neverSignedIn.length)}
          hint="Contas que ainda não entraram"
        />
      </AdminMetrics>
      <AdminPanel title="Acessos da equipe">
        {teamError ? (
          <AdminAlert tone="danger">Não foi possível carregar os acessos.</AdminAlert>
        ) : (
          <AdminTable label="Acessos dos operadores">
            <thead>
              <tr>
                <th>Conta</th>
                <th>Perfil</th>
                <th>2FA</th>
                <th>Sessões</th>
                <th>Ação</th>
              </tr>
            </thead>
            <tbody>
              {active.map((member) => {
                const recent = sessions.get(member.user_id) ?? null;
                return (
                  <tr key={member.user_id}>
                    <td>
                      {member.email}
                      {member.user_id === user.id ? " (você)" : ""}
                    </td>
                    <td>{OPERATOR_ROLE_LABELS[member.operator_role] ?? member.operator_role}</td>
                    <td>{member.mfa_enabled ? "Ativa" : "Pendente"}</td>
                    <td>{recent === null ? "Indisponível" : recent}</td>
                    <td>
                      {admin && member.user_id !== user.id && recent !== null && recent > 0 ? (
                        <form action={endUserSessions}>
                          <input type="hidden" name="user_id" value={member.user_id} />
                          <input type="hidden" name="return_to" value="/operador/seguranca" />
                          <AdminConfirmFormButton confirmation="Encerrar todas as sessões desta pessoa?">
                            Encerrar sessões
                          </AdminConfirmFormButton>
                        </form>
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </AdminTable>
        )}
      </AdminPanel>
      <AdminPanel title="Sessões e eventos sensíveis">
        <nav className="tabs" aria-label="Filtrar eventos">
          <Link className={selectedType === "todos" ? "tab active" : "tab"} href={hrefFor("")}>
            Todos
          </Link>
          {eventTypes.map(([key, label]) => (
            <Link key={key} className={selectedType === key ? "tab active" : "tab"} href={hrefFor(key)}>
              {label}
            </Link>
          ))}
        </nav>
        <AdminTable label="Linha do tempo de segurança">
          <thead>
            <tr>
              <th>Data e hora</th>
              <th>Evento</th>
              <th>Responsável</th>
              <th>Ação</th>
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, 20).map((row) => (
              <tr key={`${row.event_type}-${row.id}`}>
                <td>{formatDateTime(row.created_at)}</td>
                <td className="cell-main">{TYPES[row.event_type] ?? row.event_type}</td>
                <td>{who(row.actor_id)}</td>
                <td>{row.application_id ? <Link href={`/operador/solicitacoes/${row.application_id}`}>Abrir ficha</Link> : "—"}</td>
              </tr>
            ))}
          </tbody>
        </AdminTable>
      </AdminPanel>
    </AdminScreen>
  );
}
