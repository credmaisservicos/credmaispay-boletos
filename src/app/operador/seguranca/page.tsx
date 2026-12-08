import Link from "next/link";
import { endUserSessions } from "@/app/actions/compliance";
import { ConfirmAction } from "@/components/confirm-action";
import { CountUp } from "@/components/operator/count-up";
import { ErrorNote, FilterChips } from "@/components/ui";
import { requireOperator } from "@/lib/operator/context";
import { selectByIds } from "@/lib/queries/batch";
import { percentText } from "@/lib/billing/late-charges";
import { formatCents, formatDateTime } from "@/lib/ui/labels";
import { describeSettingsChange } from "@/lib/operator/setting-labels";
import { OPERATOR_ROLE_LABELS, operatorCan, type OperatorRole } from "@/lib/operator/permissions";
import "./seguranca.css";

const SECURITY_TYPES: Record<string, string> = { "settings.changed": "Configuração alterada", "sessions.ended": "Sessões encerradas", "password.reset_requested": "Link de nova senha enviado pela matriz", "lgpd.anonymized": "Dados anonimizados (LGPD)" };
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
    case "lgpd.anonymized": return `${Number(details.records ?? 0)} cadastro(s) anonimizado(s)`;
    case "store.fees_changed": return `Comissão ${bps(details.commission_from)} → ${bps(details.commission_to)} · mensalidade ${cents(details.monthly_fee_from)} → ${cents(details.monthly_fee_to)}`;
    default: return [...part("Parcela", "installment_number"), ...part("Valor", "amount_cents", (input) => formatCents(Number(input))), ...part("Recebido", "received_cents", (input) => formatCents(Number(input))), ...part("Pago em", "paid_on"), ...part("Motivo", "reason"), ...part("Observação", "note")].join(" · ");
  }
}

/** Sensitive actions: settings changes, sessions ended, anonymizations, manual payments, cancellations, write-offs and store fee changes. */
export default async function OperatorSecurityPage({ searchParams }: { searchParams: Promise<{ tipo?: string; sessoes?: string; erro?: string }> }) {
  const { client, user, membership } = await requireOperator();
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
  const active = members.filter((member) => member.active);
  active.sort((a, b) => Number(a.mfa_enabled) - Number(b.mfa_enabled) || (b.last_sign_in_at ?? "").localeCompare(a.last_sign_in_at ?? ""));
  const withoutMfa = active.filter((member) => !member.mfa_enabled);
  const neverSignedIn = active.filter((member) => !member.last_sign_in_at);
  const mfaRequired = Boolean(platform?.require_operator_mfa);
  // Recent sessions are admin-only in the database; other roles see the list without them.
  const sessions = new Map(admin ? await Promise.all(active.map(async (member) => {
    const { data: list, error } = await client.rpc("user_recent_sessions", { p_user_id: member.user_id });
    return [member.user_id, error ? null : ((list ?? []) as unknown[]).length] as const;
  })) : []);
  // eslint-disable-next-line react-hooks/purity -- one read per request: the page is dynamic
  const dayAgo = Date.now() - 86_400_000;
  const last24h = rows.filter((row) => Date.parse(row.created_at) >= dayAgo).length;
  const alerts = [
    ...(withoutMfa.length ? [{ key: "mfa", text: `${withoutMfa.length} pessoa(s) ativa(s) sem verificação em duas etapas: ${withoutMfa.map((member) => member.email).join(", ")}.`, hint: mfaRequired ? "A plataforma exige 2FA: essas pessoas não acessam o painel até ativar." : "Peça que ativem em Minha conta." }] : []),
    ...(neverSignedIn.length ? [{ key: "invite", text: `${neverSignedIn.length} convite(s) ainda não usado(s): ${neverSignedIn.map((member) => member.email).join(", ")}.`, hint: "Cancele o convite em Equipe se não for mais necessário." }] : []),
    ...(platform && !mfaRequired ? [{ key: "required", text: "A 2FA não é obrigatória para operadores.", hint: "A exigência fica em Configurações." }] : []),
  ];

  return <div className="page-content ob-page">
    <header className="ob-hello"><div><p>Sistema</p><h1>Segurança</h1></div>
      <div className="ob-acts"><Link href="/operador/auditoria" className="ob-btn">Auditoria completa</Link>{admin && <Link href="/operador/equipe" className="ob-btn is-dark">Gerenciar equipe</Link>}</div></header>
    <p className="ob-quiet">Quem acessa, com que proteção, e as ações sensíveis: configurações alteradas, sessões encerradas, anonimizações, baixas manuais, cancelamentos, baixas como perda e condições de loja. Administradores recebem um aviso a cada uma.</p>
    {params.sessoes && <div className="info-banner" role="status">Sessões encerradas. A pessoa precisa entrar de novo em até cerca de 1 hora.</div>}
    {params.erro && <div className="form-error" role="alert">Não foi possível encerrar as sessões. Atualize a página e tente de novo.</div>}
    <div className="ob-grid sec-grid">
      <section className="ob-card ob-dark sec-cover"><div className="ob-head"><h2>Equipe com 2FA</h2></div>
        <div className="ob-kpi"><div><strong className="ob-big">{teamError ? "—" : <><CountUp value={active.length - withoutMfa.length} /> <span className="ob-label">de {active.length}</span></>}</strong><small>{platformError || !platform ? "Exigência de 2FA indisponível" : mfaRequired ? "2FA obrigatória para operadores" : "2FA opcional para operadores"}</small></div></div></section>
      <section className="ob-card"><div className="ob-head"><h2>Ações sensíveis em 24 h</h2></div>
        <div className="ob-kpi"><div><strong className="ob-big"><CountUp value={last24h} /></strong><small>{last24h ? "Veja a linha do tempo abaixo." : "Nenhuma nas últimas 24 horas."}</small></div></div></section>
      <section className="ob-card sec-alerts" aria-labelledby="sec-alerts"><div className="ob-head"><h2 id="sec-alerts">Alertas de acesso</h2></div>
        {teamError ? <ErrorNote retry>Os dados de acesso da equipe estão indisponíveis.</ErrorNote> : alerts.length === 0 ? <p className="ob-ghost">Tudo certo: toda a equipe ativa usa 2FA e nenhum convite está parado.</p>
          : <ul className="ob-list">{alerts.map((alert) => <li key={alert.key}><div className="sec-alert"><span className="ob-ico" aria-hidden="true">!</span><span className="ob-txt"><strong>{alert.text}</strong><small>{alert.hint}</small></span></div></li>)}</ul>}</section>
    </div>
    <div className="ob-grid sec-grid-2">
      <section className="ob-card" aria-labelledby="sec-team"><div className="ob-head"><h2 id="sec-team">Acessos da equipe</h2><span className="ob-label">{active.length} ativa(s)</span></div>
        {teamError ? <ErrorNote retry>Os acessos da equipe estão indisponíveis.</ErrorNote> : active.length === 0 ? <p className="ob-ghost">Nenhum operador ativo para mostrar.</p> : <ul className="ob-list">{active.map((member) => {
          const open = sessions.get(member.user_id) ?? null;
          return <li key={member.user_id}><div className="sec-person"><span className="ob-txt"><strong>{member.email}{member.user_id === user.id ? " (você)" : ""}</strong>
            <small>{OPERATOR_ROLE_LABELS[member.operator_role] ?? member.operator_role} · {member.mfa_enabled ? "2FA ativa" : "sem 2FA"} · {member.last_sign_in_at ? `último acesso ${formatDateTime(member.last_sign_in_at)}` : "ainda não entrou"}{admin && (open === null ? " · histórico de sessões indisponível" : ` · ${open} sessão(ões) recente(s)`)}</small></span>
            {admin && member.user_id !== user.id && open !== null && open > 0 && <ConfirmAction action={endUserSessions} hidden={{ user_id: member.user_id, return_to: "/operador/seguranca" }} label="Encerrar sessões" warning="Desconecta a pessoa em todos os aparelhos. Ela precisa entrar de novo em até cerca de 1 hora." confirmLabel="Confirmo o encerramento" />}</div></li>;
        })}</ul>}
        {!teamError && <dl className="sec-facts">
          <div><dt>Sem 2FA</dt><dd>{withoutMfa.length}</dd></div>
          <div><dt>Convites não usados</dt><dd>{neverSignedIn.length}</dd></div>
          <div><dt>Contas desativadas</dt><dd>{members.length - active.length}</dd></div>
          {admin && <div><dt>Sessões recentes</dt><dd>{[...sessions.values()].some((value) => value === null) ? "Dados parciais" : [...sessions.values()].reduce<number>((total, value) => total + (value ?? 0), 0)}</dd></div>}
        </dl>}</section>
    </div>
    <section className="ob-card" aria-labelledby="sec-events">
      <div className="ob-head"><div><h2 id="sec-events">Eventos sensíveis</h2><p>Últimos {LIMIT} · mais recentes primeiro</p></div><span className="ob-label">{rows.length}</span></div>
      <FilterChips active={type || "todos"} items={[{ key: "todos", label: "Todos", href: hrefFor("") }, ...Object.entries(TYPES).map(([key, label]) => ({ key, label, href: hrefFor(key) }))]} />
      {(security.error || audit.error) && <ErrorNote retry>Não foi possível carregar todos os eventos.</ErrorNote>}
      {rows.length === 0 && !security.error && !audit.error && <p className="ob-ghost">Nenhum evento neste filtro. Mudanças de configuração, baixas manuais e cancelamentos aparecem aqui.</p>}
      <ol className="sec-events">{rows.map((row) => <li key={`${row.event_type}-${row.id}`}>
        <time dateTime={row.created_at}>{formatDateTime(row.created_at)}</time>
        <div><strong>{TYPES[row.event_type] ?? row.event_type}</strong>
          <p>{who(row.actor_id)}{row.store_id ? <> · <Link className="table-link" href={`/operador/lojas/${row.store_id}`}>{storeName.get(row.store_id) ?? "Loja"}</Link></> : ""}</p>
          {describe(row, who) && <p className="sec-detail">{describe(row, who)}</p>}</div>
        {row.application_id && <Link href={`/operador/solicitacoes/${row.application_id}`} className="ob-chip">Solicitação</Link>}
      </li>)}</ol>
    </section>
      <details className="ob-card"><summary>Eventos por tipo</summary>{type && <Link className="ob-chip" href={hrefFor("")}>Ver todos</Link>}
        <ul className="ob-bars">{Object.entries(TYPES).map(([key, label]) => { const total = rows.filter((row) => row.event_type === key).length; return <li key={key}><Link href={hrefFor(key)} aria-current={type === key ? "page" : undefined}><span>{label}</span><span className="ob-track"><i style={{ width: `${rows.length ? Math.max(total ? 4 : 0, Math.round((total / rows.length) * 100)) : 0}%` }} /></span><b>{total}</b></Link></li>; })}</ul>
        {type && <p className="ob-quiet">As contagens consideram o filtro atual.</p>}</details>
    <p className="ob-quiet">Quem: e-mail para operadores; usuários de loja aparecem pelo final do identificador (veja o e-mail em Auditoria, filtrando a loja).</p>
  </div>;
}
