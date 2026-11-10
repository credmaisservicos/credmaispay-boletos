import { ActionMenu } from "@/components/action-menu";
import { ShieldCheck, UserPlus } from "lucide-react";
import { inviteOperator, setOperatorAccess } from "@/app/actions/operator-team";
import { resetUserMfa } from "@/app/actions/improvements";
import { endUserSessions } from "@/app/actions/compliance";
import { ConfirmAction } from "@/components/confirm-action";
import { ErrorNote, FilterChips } from "@/components/ui";
import { requireOperatorPermission } from "@/lib/operator/context";
import { OPERATOR_ROLE_LABELS, type OperatorRole } from "@/lib/operator/permissions";
import { formatDateTime } from "@/lib/ui/labels";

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

type Member = { user_id: string; email: string; operator_role: OperatorRole; active: boolean; last_sign_in_at: string | null; mfa_enabled: boolean; created_at: string };

export default async function OperatorTeamPage({ searchParams }: { searchParams: Promise<{ erro?: string; convite?: string; atualizado?: string; "2fa"?: string; sessoes?: string; situacao?: string }> }) {
  const { client, user } = await requireOperatorPermission("admin");
  const [{ data, error }, params] = await Promise.all([client.rpc("operator_team"), searchParams]);
  const all = (data ?? []) as Member[];
  const view = params.situacao === "ativos" || params.situacao === "desativados" ? params.situacao : "todos";
  const members = view === "todos" ? all : all.filter((member) => member.active === (view === "ativos"));
  const { data: platform } = await client.from("platform_settings").select("require_operator_mfa").eq("singleton", true).maybeSingle();
  const mfaRequired = Boolean(platform?.require_operator_mfa);
  // Recent sessions per operator (admin-only function): when, approximate IP and browser.
  const sessions = new Map(await Promise.all(members.map(async (member) => {
    const { data: rows } = await client.rpc("user_recent_sessions", { p_user_id: member.user_id });
    return [member.user_id, (rows ?? []) as { created_at: string; refreshed_at: string | null; ip: string | null; user_agent: string | null }[]] as const;
  })));
  const browser = (agent: string | null) => !agent ? "navegador desconhecido" : /Edg\//.test(agent) ? "Edge" : /Chrome\//.test(agent) ? "Chrome" : /Firefox\//.test(agent) ? "Firefox" : /Safari\//.test(agent) ? "Safari" : "outro navegador";
  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Sistema</p><h1>Equipe CredMaisPay</h1><p>Quem opera o sistema e o que cada pessoa pode fazer. Todos consultam; as ações dependem do papel.</p></div></div>
    {params.convite && <div className="info-banner" role="status">Operador adicionado. Quem ainda não tinha conta recebe um e-mail para criar a senha.</div>}
    {params.atualizado && <div className="info-banner" role="status">Acesso atualizado.</div>}
    {params["2fa"] && <div className="info-banner" role="status">Verificação em duas etapas redefinida. A pessoa entra só com a senha e deve ativar a 2FA de novo em Minha conta.</div>}
    {params.sessoes && <div className="info-banner" role="status">Sessões encerradas. A pessoa precisa entrar de novo em até cerca de 1 hora (o acesso já aberto vale até expirar).</div>}
    {params.erro && <div className="form-error mb-4" role="alert">{MESSAGES[params.erro] ?? "Não foi possível concluir."}</div>}
    {error && <ErrorNote retry>Não foi possível carregar a equipe.</ErrorNote>}

    <div className="detail-main">
      <section className="panel">
        <div className="panel-header"><div><h2>Operadores</h2><p>Administrador: tudo · Analista: análise de crédito · Financeiro: baixas, boletos, acordos, repasses e mensalidades. “Desativado” tira o acesso da pessoa ao salvar.</p></div><span className="count-pill">{members.length}</span></div>
        <FilterChips active={view} items={[["ativos", "Ativos"], ["desativados", "Desativados"], ["todos", "Todos"]].map(([key, label]) => ({ key, label, href: `/operador/equipe?situacao=${key}`, count: all.filter((member) => key === "todos" || member.active === (key === "ativos")).length }))} />
        {members.length === 0 && !error && <p className="empty-state">Nenhuma pessoa neste filtro.</p>}
        <ul className="action-list">{members.map((member) => {
          const self = member.user_id === user.id;
          return <li key={member.user_id} className={`action-item ${member.active ? "is-approved" : "is-expired"}`}>
            <div className="min-w-0"><strong>{member.email}{self ? " (você)" : ""}</strong>
              <small>{OPERATOR_ROLE_LABELS[member.operator_role] ?? member.operator_role} · {member.active ? "ativo" : "desativado"} · {member.last_sign_in_at ? `último acesso ${formatDateTime(member.last_sign_in_at)}` : "ainda não entrou"}{member.mfa_enabled ? " · 2FA ativa" : ""}</small>
              {!member.mfa_enabled && <small><span className={`status-pill ${mfaRequired && member.active ? "status-declined" : "status-pending"}`}>sem 2FA</span>{mfaRequired ? " A plataforma exige 2FA: sem ela a pessoa não acessa o painel." : ""}</small>}
              {(sessions.get(member.user_id) ?? []).length > 0 && <details className="mt-1"><summary className="cursor-pointer text-[11px] text-brand disclosure-button">Acessos recentes</summary>
                <ul className="mt-1 grid gap-0.5 text-[11px] text-muted">{(sessions.get(member.user_id) ?? []).map((session, index) => <li key={index}>{formatDateTime(session.created_at)} · {browser(session.user_agent)}{session.ip ? ` · IP ${session.ip}` : ""}</li>)}</ul></details>}
              {member.mfa_enabled && !self && <div className="mt-1"><ConfirmAction action={resetUserMfa} hidden={{ user_id: member.user_id, return_to: "/operador/equipe" }} label="Redefinir 2FA" warning="Use só se a pessoa perdeu o celular. Confirme a identidade dela antes; fica na auditoria." confirmLabel="Confirmo a redefinição" /></div>}
              {!self && (sessions.get(member.user_id) ?? []).length > 0 && <div className="mt-1"><ConfirmAction action={endUserSessions} hidden={{ user_id: member.user_id, return_to: "/operador/equipe" }} label="Encerrar sessões" warning="Desconecta a pessoa em todos os aparelhos. Ela precisa entrar de novo em até cerca de 1 hora." confirmLabel="Confirmo o encerramento" /></div>}</div>
            <ActionMenu title={member.email}>
            {!self && member.active && !member.last_sign_in_at && <ConfirmAction action={setOperatorAccess} hidden={{ user_id: member.user_id, operator_role: member.operator_role, active: "false" }} label="Cancelar convite" warning="Desativa o acesso deste convite. O histórico é preservado e o link de e-mail não concede acesso ao painel." confirmLabel="Confirmo cancelar o convite" />}
            <form action={setOperatorAccess} className="inline-actions shrink-0">
              <input type="hidden" name="user_id" value={member.user_id} />
              <label className="screen-reader-only" htmlFor={`role-${member.user_id}`}>Papel</label>
              <select id={`role-${member.user_id}`} name="operator_role" defaultValue={member.operator_role}>{Object.entries(OPERATOR_ROLE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
              <label className="screen-reader-only" htmlFor={`active-${member.user_id}`}>Situação</label>
              <select id={`active-${member.user_id}`} name="active" defaultValue={String(member.active)}><option value="true">Ativo</option><option value="false">Desativado</option></select>
              <button className="button-secondary" type="submit">Salvar acesso</button>
            </form></ActionMenu>
          </li>;
        })}</ul>
      </section>

      <section className="detail-card">
        <div className="form-panel-heading"><span className="form-step"><UserPlus size={15} /></span><div><h2>Adicionar operador</h2><p>O e-mail não pode ser de usuário de loja.</p></div></div>
        <form action={inviteOperator} className="decision-form">
          <div className="form-field"><label htmlFor="operator-email">E-mail</label><input id="operator-email" name="email" type="email" required autoComplete="off" /></div>
          <div className="form-field"><label htmlFor="operator-role">Papel</label><select id="operator-role" name="operator_role" defaultValue="analyst">{Object.entries(OPERATOR_ROLE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></div>
          <button className="button-primary" type="submit">Adicionar operador</button>
        </form>
        <p className="status-explainer"><ShieldCheck size={13} className="mr-1 inline" />Recomende que cada operador ative a verificação em duas etapas em Minha conta.</p>
      </section>
    </div>
  </div>;
}
