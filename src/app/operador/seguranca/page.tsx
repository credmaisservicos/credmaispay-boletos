import Link from "next/link";
import type { ReactNode } from "react";
import { endUserSessions } from "@/app/actions/compliance";
import { AdminAlert, AdminBadge, AdminEmpty, AdminPanel, AdminScreen, AdminTable } from "@/components/operator/admin-ui";
import { AdminConfirmFormButton } from "@/components/operator/admin-settings-history-controls";
import { requireOperator } from "@/lib/operator/context";
import { selectByIds } from "@/lib/queries/batch";
import { percentText } from "@/lib/billing/late-charges";
import { formatCents, formatDateTime } from "@/lib/ui/labels";
import { describeSettingsChange } from "@/lib/operator/setting-labels";
import { OPERATOR_ROLE_LABELS, operatorCan, type OperatorRole } from "@/lib/operator/permissions";
import { ProtoCard, ProtoHead, ProtoMetric } from "@/components/op/proto-primitives";

const RedeHead = ({ title, description, eyebrow, actions }: { title: string; description?: ReactNode; eyebrow?: ReactNode; actions?: ReactNode }) => <header className="screen-head"><div className="titles">{eyebrow && <div className="small muted">{eyebrow}</div>}<h1>{title}</h1>{description && <p className="lede">{description}</p>}</div>{actions && <div className="head-actions">{actions}</div>}</header>;
const RedeMetrics = ({ children }: { children: ReactNode }) => <div className="metrics">{children}</div>;
const RedeMetric = ({ label, value, note, tone }: { label: string; value: ReactNode; note?: ReactNode; tone?: "attn" | "risk" }) => <article className={`metric${tone ? ` ${tone}` : ""}`}><div className="m-label">{label}</div><div className="m-value">{value}</div>{note && <div className="m-note">{note}</div>}</article>;

const SECURITY_TYPES: Record<string, string> = { "settings.changed": "Configuração alterada", "sessions.ended": "Sessões encerradas", "password.reset_requested": "Link de nova senha enviado", "lgpd.anonymized": "Dados anonimizados (LGPD)" };
const AUDIT_TYPES: Record<string, string> = { "installment.paid_manual": "Baixa manual", "installment.cancelled": "Parcela cancelada", "installment.written_off": "Baixa como perda", "store.fees_changed": "Condições da loja alteradas" };
const TYPES = { ...SECURITY_TYPES, ...AUDIT_TYPES };
const LIMIT = 200;
type TeamMember = { user_id: string; email: string; operator_role: OperatorRole; active: boolean; last_sign_in_at: string | null; mfa_enabled: boolean };
type Row = { id: string; created_at: string; actor_id: string | null; event_type: string; store_id: string | null; application_id?: string | null; target_user_id?: string | null; details: Record<string, unknown> | null };
const bps = (input: unknown) => input === null || input === undefined ? "padrão" : percentText(Number(input));
const cents = (input: unknown) => input === null || input === undefined ? "padrão" : formatCents(Number(input));

function describe(row: Row, who: (id: string | null | undefined) => string) {
  const details = row.details ?? {};
  const part = (label: string, key: string, format: (input: unknown) => string = String) => details[key] === undefined || details[key] === null || details[key] === "" ? [] : [`${label} ${format(details[key])}`];
  switch (row.event_type) {
    case "settings.changed": return describeSettingsChange(details);
    case "sessions.ended": return `De ${who(row.target_user_id)} · ${Number(details.sessions ?? 0)} sessão(ões)`;
    case "password.reset_requested": return `Para ${who(row.target_user_id)}`;
    case "lgpd.anonymized": return `${Number(details.records ?? 0)} cadastro(s) anonimizados`;
    case "store.fees_changed": return `Comissão ${bps(details.commission_from)} → ${bps(details.commission_to)} · mensalidade ${cents(details.monthly_fee_from)} → ${cents(details.monthly_fee_to)}`;
    default: return [...part("Parcela", "installment_number"), ...part("Valor", "amount_cents", (input) => formatCents(Number(input))), ...part("Recebido", "received_cents", (input) => formatCents(Number(input))), ...part("Pago em", "paid_on"), ...part("Motivo", "reason"), ...part("Observação", "note")].join(" · ");
  }
}

export default async function OperatorSecurityPage({ searchParams }: { searchParams: Promise<{ tipo?: string; sessoes?: string; erro?: string }> }) {
  const { client, user, membership: membershipValue } = await requireOperator();
  const membership = { ...membershipValue, operator_role: membershipValue.operator_role ?? "viewer" as OperatorRole };
  const params = await searchParams;
  const type = params.tipo && TYPES[params.tipo] ? params.tipo : "";
  const wantsSecurity = !type || Boolean(SECURITY_TYPES[type]);
  const wantsAudit = !type || Boolean(AUDIT_TYPES[type]);
  const [security, audit, { data: team, error: teamError }, { data: platform, error: platformError }] = await Promise.all([
    wantsSecurity ? client.from("security_events").select("id, created_at, actor_id, event_type, store_id, target_user_id, details").in("event_type", type ? [type] : Object.keys(SECURITY_TYPES)).order("created_at", { ascending: false }).limit(LIMIT) : Promise.resolve({ data: [], error: null }),
    wantsAudit ? client.from("audit_events").select("id, created_at, actor_id, event_type, store_id, application_id, details").in("event_type", type ? [type] : Object.keys(AUDIT_TYPES)).order("created_at", { ascending: false }).limit(LIMIT) : Promise.resolve({ data: [], error: null }),
    client.rpc("operator_team"),
    client.from("platform_settings").select("require_operator_mfa").eq("singleton", true).maybeSingle(),
  ]);
  const rows = [...((security.data ?? []) as Row[]), ...((audit.data ?? []) as Row[])].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, LIMIT);
  const { data: stores } = await selectByIds<{ id: string; name: string }>(client, "stores", "id, name", rows.flatMap((row) => row.store_id ? [row.store_id] : []));
  const storeName = new Map(stores.map((store) => [store.id, store.name]));
  const emailById = new Map(((team ?? []) as { user_id: string; email: string }[]).map((member) => [member.user_id, member.email]));
  const who = (id: string | null | undefined) => !id ? "Sistema / banco" : emailById.get(id) ?? `Usuário …${id.slice(-6)}`;
  const hrefFor = (key: string) => key ? `/operador/seguranca?tipo=${encodeURIComponent(key)}` : "/operador/seguranca";
  const admin = operatorCan(membership.operator_role, "admin");
  const members = (team ?? []) as TeamMember[];
  const active = members.filter((member) => member.active).sort((a, b) => Number(a.mfa_enabled) - Number(b.mfa_enabled) || (b.last_sign_in_at ?? "").localeCompare(a.last_sign_in_at ?? ""));
  const withoutMfa = active.filter((member) => !member.mfa_enabled);
  const neverSignedIn = active.filter((member) => !member.last_sign_in_at);
  const mfaRequired = Boolean(platform?.require_operator_mfa);
  const sessions = new Map(admin ? await Promise.all(active.map(async (member) => {
    const { data: list, error } = await client.rpc("user_recent_sessions", { p_user_id: member.user_id });
    return [member.user_id, error ? null : ((list ?? []) as unknown[]).length] as const;
  })) : []);
  // eslint-disable-next-line react-hooks/purity -- one read per request: the page is dynamic
  const dayAgo = Date.now() - 86_400_000;
  const last24h = rows.filter((row) => Date.parse(row.created_at) >= dayAgo).length;
  const alerts = [
    ...(withoutMfa.length ? [{ key: "mfa", text: `${withoutMfa.length} pessoa(s) ativa(s) sem verificação em duas etapas: ${withoutMfa.map((member) => member.email).join(", ")}.`, hint: mfaRequired ? "A plataforma exige 2FA; ativem para continuar acessando." : "Ativem em Minha conta." }] : []),
    ...(neverSignedIn.length ? [{ key: "invite", text: `${neverSignedIn.length} convite(s) ainda não usado(s): ${neverSignedIn.map((member) => member.email).join(", ")}.`, hint: "Revise em Equipe se esses acessos ainda são necessários." }] : []),
    ...(platform && !mfaRequired ? [{ key: "required", text: "A verificação em duas etapas não é obrigatória para operadores.", hint: "A exigência pode ser alterada em Configurações." }] : []),
  ];
  const eventTypes = Object.entries(TYPES);
  const selectedType = type || "todos";

  return <AdminScreen>{params.sessoes && <AdminAlert tone="success">Sessões encerradas. A pessoa precisará entrar novamente.</AdminAlert>}{params.erro && <AdminAlert tone="danger">Não foi possível encerrar as sessões. Atualize a página e tente novamente.</AdminAlert>}<ProtoHead title="Segurança" lede="Sua conta é a única do painel: sessões abertas, verificação em duas etapas e proteções dos dados." actions={<><Link className="btn" href="/operador/auditoria">Auditoria completa</Link>{admin && <Link className="btn btn-primary" href="/operador/equipe">Gerenciar equipe</Link>}</>} /><div className="grid-2"><ProtoCard title="Sua conta"><dl className="a2-account-facts"><div><dt>Nome</dt><dd>{user.email ?? "—"}</dd></div><div><dt>Acesso</dt><dd>{OPERATOR_ROLE_LABELS[membership.operator_role] ?? membership.operator_role}</dd></div><div><dt>Último login</dt><dd>{user.last_sign_in_at ? formatDateTime(user.last_sign_in_at) : "Indisponível"}</dd></div></dl></ProtoCard><ProtoCard title="Proteções"><div className="task-list"><div className="task-row"><span className="task-body"><strong className="task-title">Verificação em duas etapas</strong><span className="task-sub">Código no celular a cada login novo</span></span><AdminBadge tone={user.factors?.length ? "success" : "warning"}>{user.factors?.length ? "Ativa" : "Desativada"}</AdminBadge></div><div className="task-row"><span className="task-body"><strong className="task-title">Documentos por link assinado</strong><span className="task-sub">Com registro de acesso na auditoria</span></span><AdminBadge tone="success">Ativa</AdminBadge></div></div></ProtoCard></div><div className="metrics"><ProtoMetric label="Equipe ativa com 2FA" value={teamError ? "Indisponível" : `${active.length - withoutMfa.length} de ${active.length}`} note={mfaRequired ? "Obrigatória para operadores" : "Opcional para operadores"} /><ProtoMetric label="Eventos sensíveis em 24 h" value={String(last24h)} note="Consulte a auditoria" /><ProtoMetric label="Sem 2FA" value={teamError ? "—" : String(withoutMfa.length)} note="Contas ativas" tone={withoutMfa.length ? "attn" : undefined} /><ProtoMetric label="Convites sem acesso" value={teamError ? "—" : String(neverSignedIn.length)} note="Contas que ainda não entraram" /></div><ProtoCard title="Acessos da equipe">{teamError ? <AdminAlert tone="danger">Não foi possível carregar os acessos.</AdminAlert> : <AdminTable label="Acessos dos operadores"><thead><tr><th>Conta</th><th>Perfil</th><th>2FA</th><th>Sessões</th><th>Ação</th></tr></thead><tbody>{active.map((member) => { const recent = sessions.get(member.user_id) ?? null; return <tr key={member.user_id}><td>{member.email}{member.user_id === user.id ? " (você)" : ""}</td><td>{OPERATOR_ROLE_LABELS[member.operator_role] ?? member.operator_role}</td><td>{member.mfa_enabled ? "Ativa" : "Pendente"}</td><td>{recent === null ? "Indisponível" : recent}</td><td>{admin && member.user_id !== user.id && recent !== null && recent > 0 ? <form action={endUserSessions}><input type="hidden" name="user_id" value={member.user_id} /><input type="hidden" name="return_to" value="/operador/seguranca" /><AdminConfirmFormButton confirmation="Encerrar todas as sessões desta pessoa?">Encerrar sessões</AdminConfirmFormButton></form> : "—"}</td></tr>; })}</tbody></AdminTable>}</ProtoCard><ProtoCard title="Sessões e eventos sensíveis"><nav className="tabs" aria-label="Filtrar eventos"><Link className={selectedType === "todos" ? "tab active" : "tab"} href={hrefFor("")}>Todos</Link>{eventTypes.map(([key, label]) => <Link key={key} className={selectedType === key ? "tab active" : "tab"} href={hrefFor(key)}>{label}</Link>)}</nav><AdminTable label="Linha do tempo de segurança"><thead><tr><th>Data e hora</th><th>Evento</th><th>Responsável</th><th>Ação</th></tr></thead><tbody>{rows.slice(0, 20).map((row) => <tr key={`${row.event_type}-${row.id}`}><td>{formatDateTime(row.created_at)}</td><td className="cell-main">{TYPES[row.event_type] ?? row.event_type}</td><td>{who(row.actor_id)}</td><td>{row.application_id ? <Link href={`/operador/solicitacoes/${row.application_id}`}>Abrir ficha</Link> : "—"}</td></tr>)}</tbody></AdminTable></ProtoCard></AdminScreen>;
  /* legacy body retained below for the action/query migration
  return <AdminScreen><div className="rede-screen">
    <RedeHead eyebrow="Sistema · Acesso" title="Segurança" description="Acompanhe proteção da equipe, sessões e alterações sensíveis."
      actions={<><Link className="btn" href="/operador/auditoria">Auditoria completa</Link>{admin && <Link className="btn btn-primary" href="/operador/equipe">Gerenciar equipe</Link>}</>} />
    {params.sessoes && <AdminAlert tone="success">Sessões encerradas. A pessoa precisará entrar novamente.</AdminAlert>}
    {params.erro && <AdminAlert tone="danger">Não foi possível encerrar as sessões. Atualize a página e tente novamente.</AdminAlert>}
    <RedeMetrics>
      <RedeMetric label="Equipe ativa com 2FA" value={teamError ? "Indisponível" : `${active.length - withoutMfa.length} de ${active.length}`} note={platformError || !platform ? "Exigência da plataforma indisponível" : mfaRequired ? "Obrigatória para operadores" : "Opcional para operadores"} />
      <RedeMetric label="Eventos sensíveis em 24 h" value={String(last24h)} note={last24h ? "Consulte a linha do tempo abaixo" : "Nenhum evento recente"} />
      <RedeMetric label="Sem 2FA" value={teamError ? "—" : String(withoutMfa.length)} note="Contas ativas" tone={withoutMfa.length ? "attn" : undefined} />
      <RedeMetric label="Convites sem acesso" value={teamError ? "—" : String(neverSignedIn.length)} note="Contas ativas que ainda não entraram" />
    </RedeMetrics>

    <div className="grid-2">
      <AdminPanel title="Atenção no acesso" description="Pendências de autenticação e convites.">
        {teamError ? <AdminAlert tone="danger">Os dados da equipe estão indisponíveis.</AdminAlert> : alerts.length === 0 ? <AdminEmpty title="A equipe ativa está em dia" description="Todos os operadores usam 2FA e não há convites sem primeiro acesso." /> : <ul className="a2-plain-list">{alerts.map((alert) => <li key={alert.key}><strong>{alert.text}</strong><span>{alert.hint}</span></li>)}</ul>}
      </AdminPanel>
      <AdminPanel title="Acessos da equipe" description={`${active.length} conta(s) ativa(s).` }>
        {teamError ? <AdminAlert tone="danger">Não foi possível carregar os acessos.</AdminAlert> : active.length === 0 ? <AdminEmpty title="Nenhum operador ativo" /> : <AdminTable label="Acessos dos operadores"><thead><tr><th>Conta</th><th>Perfil</th><th>2FA</th><th>Último acesso</th>{admin && <th>Sessões</th>}{admin && <th>Ação</th>}</tr></thead><tbody>{active.map((member) => {
          const recentSessions = sessions.get(member.user_id) ?? null;
          return <tr key={member.user_id}><td>{member.email}{member.user_id === user.id ? " (você)" : ""}</td><td>{OPERATOR_ROLE_LABELS[member.operator_role] ?? member.operator_role}</td><td>{member.mfa_enabled ? "Ativa" : "Pendente"}</td><td>{member.last_sign_in_at ? formatDateTime(member.last_sign_in_at) : "Ainda não entrou"}</td>{admin && <td>{recentSessions === null ? "Indisponível" : recentSessions}</td>}{admin && <td>{member.user_id !== user.id && recentSessions !== null && recentSessions > 0 ? <form action={endUserSessions} className="a2-inline-form"><input type="hidden" name="user_id" value={member.user_id} /><input type="hidden" name="return_to" value="/operador/seguranca" /><AdminConfirmFormButton confirmation={`Encerrar todas as sessões de ${member.email}? A pessoa precisará entrar novamente.`}>Encerrar sessões</AdminConfirmFormButton></form> : "—"}</td>}</tr>;
        })}</tbody></AdminTable>}
        {admin && <p className="a2-muted">Sessões recentes: {[...sessions.values()].some((value) => value === null) ? "dados parciais" : [...sessions.values()].reduce<number>((sum, value) => sum + (value ?? 0), 0)}.</p>}
      </AdminPanel>
    </div>

    <AdminPanel title="Eventos sensíveis" description={`Até ${LIMIT} eventos, do mais recente ao mais antigo. Quem não é operador aparece identificado pelo final do usuário.`}>
      <nav className="a2-filter-links" aria-label="Filtrar eventos">{[["todos", "Todos", hrefFor("")], ...eventTypes.map(([key, label]) => [key, label, hrefFor(key)])].map(([key, label, href]) => <Link key={key} href={href} aria-current={selectedType === key ? "page" : undefined}>{label}</Link>)}</nav>
      {(security.error || audit.error) && <AdminAlert tone="warning">Não foi possível carregar todos os eventos.</AdminAlert>}
      {rows.length === 0 && !security.error && !audit.error ? <AdminEmpty title="Nenhum evento para este filtro" /> : <AdminTable label="Linha do tempo de segurança e auditoria"><thead><tr><th>Data e hora</th><th>Evento</th><th>Responsável</th><th>Loja</th><th>Detalhes</th><th>Registro</th></tr></thead><tbody>{rows.map((row) => <tr key={`${row.event_type}-${row.id}`}><td>{formatDateTime(row.created_at)}</td><td>{TYPES[row.event_type] ?? row.event_type}</td><td>{who(row.actor_id)}</td><td>{row.store_id ? <Link className="a2-text-link" href={`/operador/lojas/${row.store_id}`}>{storeName.get(row.store_id) ?? "Loja"}</Link> : "—"}</td><td>{describe(row, who) || "—"}</td><td>{row.application_id ? <Link className="a2-text-link" href={`/operador/solicitacoes/${row.application_id}`}>Abrir ficha</Link> : "—"}</td></tr>)}</tbody></AdminTable>}
    </AdminPanel>
  </div></AdminScreen>;
  */
}
