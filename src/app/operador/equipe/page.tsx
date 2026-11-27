import { OperatorInviteForm } from "./invite-form";
import Link from "next/link";
import { ActionMenu } from "@/components/action-menu";
import { Check, ShieldCheck, UserPlus, X } from "lucide-react";
import { setOperatorAccess } from "@/app/actions/operator-team";
import { resetUserMfa } from "@/app/actions/improvements";
import { endUserSessions } from "@/app/actions/compliance";
import { ConfirmAction } from "@/components/confirm-action";
import { ModalAction } from "@/components/modal-action";
import { PendingSubmit } from "@/components/pending-submit";
import { CountUp } from "@/components/operator/count-up";
import { AccessReviewCard } from "@/components/access-review-card";
import { ErrorNote, FilterChips } from "@/components/ui";
import { requireOperatorPermission } from "@/lib/operator/context";
import { OPERATOR_ROLE_LABELS, type OperatorRole } from "@/lib/operator/permissions";
import { ROLE_CAPABILITIES } from "@/lib/operator/system-module";
import { formatDateTime } from "@/lib/ui/labels";
import "./equipe.css";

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

/** Dense team list with the permissions of each role beside it. Admin only; every action re-checks admin. */
export default async function OperatorTeamPage({ searchParams }: { searchParams: Promise<{ erro?: string; convite?: string; atualizado?: string; "2fa"?: string; sessoes?: string; filtro?: string; revisao?: string }> }) {
  const { client, user } = await requireOperatorPermission("admin");
  const [{ data, error }, params] = await Promise.all([client.rpc("operator_team"), searchParams]);
  const all = (data ?? []) as Member[];
  const view = params.filtro === "ativos" || params.filtro === "desativados" ? params.filtro : "todos";
  const members = view === "todos" ? all : all.filter((member) => member.active === (view === "ativos"));
  const { data: platform } = await client.from("platform_settings").select("require_operator_mfa").eq("singleton", true).maybeSingle();
  const mfaRequired = Boolean(platform?.require_operator_mfa);
  // Recent sessions per operator (admin-only function): when, approximate IP and browser.
  const sessions = new Map(await Promise.all(members.map(async (member) => {
    const { data: rows, error: sessionsError } = await client.rpc("user_recent_sessions", { p_user_id: member.user_id });
    return [member.user_id, sessionsError ? null : (rows ?? []) as { created_at: string; refreshed_at: string | null; ip: string | null; user_agent: string | null }[]] as const;
  })));
  const browser = (agent: string | null) => !agent ? "navegador desconhecido" : /Edg\//.test(agent) ? "Edge" : /Chrome\//.test(agent) ? "Chrome" : /Firefox\//.test(agent) ? "Firefox" : /Safari\//.test(agent) ? "Safari" : "outro navegador";
  const active = all.filter((member) => member.active);
  const withoutMfa = active.filter((member) => !member.mfa_enabled).length;
  const invited = active.filter((member) => !member.last_sign_in_at).length;
  return <div className="page-content ob-page">
    <header className="ob-hello"><div><p>Sistema</p><h1>Equipe CredMaisPay</h1><div className="ob-acts">
      <Link className="ob-chip" href="/operador/equipe/cobranca">Produtividade e prazos</Link>
      <Link className="ob-chip" href="/operador/equipe/funcoes">Acessos por função</Link>
    </div></div>
      <ul className="eq-numbers" aria-label="Resumo da equipe">
        <li><strong className="ob-big"><CountUp value={active.length} /></strong><span>ativos</span></li>
        <li><strong className={`ob-big${withoutMfa ? " eq-warn" : ""}`}><CountUp value={withoutMfa} /></strong><span>sem 2FA</span></li>
        <li><strong className="ob-big"><CountUp value={invited} /></strong><span>convites sem acesso</span></li>
      </ul></header>
    <p className="ob-quiet">Quem opera o sistema e o que cada pessoa pode fazer. Todos consultam; as ações dependem do papel. “Desativado” tira o acesso da pessoa ao salvar.</p>
    {params.convite && <div className="info-banner" role="status">Operador adicionado. Quem ainda não tinha conta recebe um e-mail para criar a senha.</div>}
    {params.atualizado && <div className="info-banner" role="status">Acesso atualizado.</div>}
    {params["2fa"] && <div className="info-banner" role="status">Verificação em duas etapas redefinida. A pessoa entra só com a senha e deve ativar a 2FA de novo em Minha conta.</div>}
    {params.sessoes && <div className="info-banner" role="status">Sessões encerradas. A pessoa precisa entrar de novo em até cerca de 1 hora (o acesso já aberto vale até expirar).</div>}
    {params.erro && <div className="form-error" role="alert">{MESSAGES[params.erro] ?? "Não foi possível concluir. Confira os dados e tente de novo; se continuar, atualize a página."}</div>}
    {error && <ErrorNote retry>Não foi possível carregar a equipe.</ErrorNote>}
    <AccessReviewCard client={client} area="operator" result={params.revisao} />

    <div className="eq-layout">
      <section className="ob-card" aria-labelledby="eq-people">
        <div className="ob-head"><h2 id="eq-people">Operadores</h2><span className="ob-label">{members.length} na lista</span></div>
        <FilterChips active={view} items={[["ativos", "Ativos"], ["desativados", "Desativados"], ["todos", "Todos"]].map(([key, label]) => ({ key, label, href: `/operador/equipe?filtro=${key}`, count: all.filter((member) => key === "todos" || member.active === (key === "ativos")).length }))} />
        {members.length === 0 && !error && <p className="ob-ghost">Nenhuma pessoa neste filtro. Adicione um operador ao lado.</p>}
        <ul className="ob-list eq-list">{members.map((member) => {
          const self = member.user_id === user.id;
          const recent = sessions.get(member.user_id) ?? null;
          return <li key={member.user_id}><div className={`eq-row${member.active ? "" : " is-off"}`}>
            <span className="ob-ico" aria-hidden="true">{member.email.slice(0, 1).toUpperCase()}</span>
            <div className="ob-txt eq-main"><strong>{member.email}{self ? " (você)" : ""}</strong>
              <small>{OPERATOR_ROLE_LABELS[member.operator_role] ?? member.operator_role} · {member.active ? "ativo" : "desativado"} · {member.last_sign_in_at ? `último acesso ${formatDateTime(member.last_sign_in_at)}` : "ainda não entrou"}</small>
              {!member.mfa_enabled && <small className={mfaRequired && member.active ? "eq-warn" : undefined}>Sem 2FA{mfaRequired ? ". A plataforma exige 2FA: sem ela a pessoa não acessa o painel." : "."}</small>}
              {recent === null && <small>Acessos recentes indisponíveis</small>}
              {recent && recent.length > 0 && <details className="eq-sessions"><summary>Acessos recentes ({recent.length})</summary>
                <ul>{recent.map((session, index) => <li key={index}>{formatDateTime(session.created_at)} · {browser(session.user_agent)}{session.ip ? ` · IP ${session.ip}` : ""}</li>)}</ul></details>}</div>
            <span className={`eq-2fa${member.mfa_enabled ? " is-on" : ""}`}>{member.mfa_enabled ? <><Check size={13} aria-hidden="true" /> 2FA</> : <><X size={13} aria-hidden="true" /> 2FA</>}</span>
            <ActionMenu title={member.email}>
              <ModalAction label="Alterar papel" title="Alterar papel" subtitle={member.email}>
                <form action={setOperatorAccess} className="boleto-form">
                  <input type="hidden" name="user_id" value={member.user_id} /><input type="hidden" name="active" value={String(member.active)} />
                  <label htmlFor={`role-${member.user_id}`}>Novo papel</label>
                  <select id={`role-${member.user_id}`} name="operator_role" defaultValue={member.operator_role}>{Object.entries(OPERATOR_ROLE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
                  <p className="form-microcopy">Papel atual de {member.email}: {OPERATOR_ROLE_LABELS[member.operator_role]}. A mudança afeta as permissões no próximo acesso e fica na auditoria.</p>
                  <label className="cancel-confirm"><input type="checkbox" required /> Confirmo a mudança de papel.</label>
                  <PendingSubmit className="button-primary" pendingLabel="Salvando…">Salvar papel</PendingSubmit>
                </form>
              </ModalAction>
              {!self && !member.active && <form action={setOperatorAccess}><input type="hidden" name="user_id" value={member.user_id} /><input type="hidden" name="operator_role" value={member.operator_role} /><input type="hidden" name="active" value="true" /><PendingSubmit className="disclosure-button" pendingLabel="Reativando…">Reativar acesso</PendingSubmit></form>}
              {!self && member.active && !member.last_sign_in_at && <ConfirmAction action={setOperatorAccess} hidden={{ user_id: member.user_id, operator_role: member.operator_role, active: "false" }} label="Cancelar convite" warning="Desativa o acesso deste convite. O histórico é preservado e o link de e-mail não concede acesso ao painel." confirmLabel="Confirmo cancelar o convite" />}
              {!self && member.active && member.last_sign_in_at && <ConfirmAction action={setOperatorAccess} hidden={{ user_id: member.user_id, operator_role: member.operator_role, active: "false" }} label="Desativar acesso" warning="A pessoa perde o acesso ao painel ao salvar. O histórico é preservado e você pode reativar depois." confirmLabel="Confirmo desativar o acesso" />}
              {member.mfa_enabled && !self && <ConfirmAction action={resetUserMfa} hidden={{ user_id: member.user_id, return_to: "/operador/equipe" }} label="Redefinir 2FA" warning={`Confirme a identidade de ${member.email} antes de redefinir. A 2FA desta conta será removida até uma nova ativação. A ação fica na auditoria.`} confirmLabel="Confirmo a redefinição" />}
              {!self && recent && recent.length > 0 && <ConfirmAction action={endUserSessions} hidden={{ user_id: member.user_id, return_to: "/operador/equipe" }} label="Encerrar sessões" warning={`Encerra as sessões de ${member.email} em todos os aparelhos. O acesso já aberto pode valer até expirar, em cerca de 1 hora.`} confirmLabel="Confirmo o encerramento" />}
            </ActionMenu>
          </div></li>;
        })}</ul>
      </section>

      <aside className="eq-side">
        <section className="ob-card ob-dark">
          <div className="ob-head"><div><h2>Adicionar operador</h2><p>O e-mail não pode ser de usuário de loja.</p></div><UserPlus size={18} aria-hidden="true" /></div>
          <OperatorInviteForm key={user.id} view={view} />
          <p className="ob-quiet"><ShieldCheck size={13} aria-hidden="true" /> Peça que cada operador ative a 2FA em Minha conta.</p>
        </section>
        <details className="ob-card" id="eq-roles">
          <summary>O que cada papel faz</summary>
          <dl className="eq-roles">{(Object.keys(OPERATOR_ROLE_LABELS) as OperatorRole[]).map((role) => <div key={role}><dt>{OPERATOR_ROLE_LABELS[role]} <span>{all.filter((member) => member.active && member.operator_role === role).length} ativo(s)</span></dt>
            <dd><ul>{ROLE_CAPABILITIES[role].can.map((item) => <li key={item} className="is-can">{item}</li>)}{ROLE_CAPABILITIES[role].cannot.map((item) => <li key={item} className="is-cannot">Não: {item.toLowerCase()}</li>)}</ul></dd></div>)}</dl>
        </details>
      </aside>
    </div>
  </div>;
}
