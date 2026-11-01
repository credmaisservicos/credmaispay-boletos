import { ShieldCheck, UserPlus } from "lucide-react";
import { inviteOperator, setOperatorAccess } from "@/app/actions/operator-team";
import { ErrorNote } from "@/components/ui";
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
  alterar: "Não foi possível alterar o acesso.",
};

type Member = { user_id: string; email: string; operator_role: OperatorRole; active: boolean; last_sign_in_at: string | null; mfa_enabled: boolean; created_at: string };

export default async function OperatorTeamPage({ searchParams }: { searchParams: Promise<{ erro?: string; convite?: string; atualizado?: string }> }) {
  const { client, user } = await requireOperatorPermission("admin");
  const [{ data, error }, params] = await Promise.all([client.rpc("operator_team"), searchParams]);
  const members = (data ?? []) as Member[];
  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Painel do operador</p><h1>Equipe CredMaisPay</h1><p>Quem opera o sistema e o que cada pessoa pode fazer. Todos consultam; as ações dependem do papel.</p></div></div>
    {params.convite && <div className="info-banner" role="status">Operador adicionado. Quem ainda não tinha conta recebe um e-mail para criar a senha.</div>}
    {params.atualizado && <div className="info-banner" role="status">Acesso atualizado.</div>}
    {params.erro && <div className="form-error mb-4" role="alert">{MESSAGES[params.erro] ?? "Não foi possível concluir."}</div>}
    {error && <ErrorNote>Não foi possível carregar a equipe.</ErrorNote>}

    <div className="detail-main">
      <section className="panel">
        <div className="panel-header"><div><h2>Operadores</h2><p>Administrador: tudo · Analista: análise de crédito · Financeiro: baixas, boletos, acordos, repasses e mensalidades</p></div><span className="count-pill">{members.length}</span></div>
        <ul className="action-list">{members.map((member) => {
          const self = member.user_id === user.id;
          return <li key={member.user_id} className={`action-item ${member.active ? "is-approved" : "is-expired"}`}>
            <div className="min-w-0"><strong>{member.email}{self ? " (você)" : ""}</strong>
              <small>{OPERATOR_ROLE_LABELS[member.operator_role] ?? member.operator_role} · {member.active ? "ativo" : "desativado"} · {member.last_sign_in_at ? `último acesso ${formatDateTime(member.last_sign_in_at)}` : "ainda não entrou"}{member.mfa_enabled ? " · 2FA ativa" : " · sem 2FA"}</small></div>
            <form action={setOperatorAccess} className="inline-actions shrink-0">
              <input type="hidden" name="user_id" value={member.user_id} />
              <label className="screen-reader-only" htmlFor={`role-${member.user_id}`}>Papel</label>
              <select id={`role-${member.user_id}`} name="operator_role" defaultValue={member.operator_role}>{Object.entries(OPERATOR_ROLE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
              <label className="screen-reader-only" htmlFor={`active-${member.user_id}`}>Situação</label>
              <select id={`active-${member.user_id}`} name="active" defaultValue={String(member.active)}><option value="true">Ativo</option><option value="false">Desativado</option></select>
              <button className="button-secondary" type="submit">Salvar</button>
            </form>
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
