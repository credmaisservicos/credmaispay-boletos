import { ActionMenu } from "@/components/action-menu";
import { redirect } from "next/navigation";
import Link from "next/link";
import { BarChart3, EyeOff, UserPlus } from "lucide-react";
import { setStaffVisibility } from "@/app/actions/store-tools";
import { endMemberSessions, inviteStaffMember, resendStaffInvite, setMemberName, setStaffActive, setStaffProfile } from "@/app/actions/team";
import { STAFF_PROFILES } from "@/lib/store/permissions";
import { ConfirmAction } from "@/components/confirm-action";
import { requireStore } from "@/lib/store/context";
import { formatDateTime } from "@/lib/ui/labels";

const MESSAGES: Record<string, string> = {
  email: "Informe um e-mail válido.",
  propria: "Você já faz parte da equipe.",
  configuracao: "Convites ainda não estão configurados no servidor. Procure a CredMaisPay.",
  envio: "Não foi possível enviar o convite. Tente novamente mais tarde.",
  convite: "Não foi possível adicionar esta pessoa. Tente novamente.",
  "outra-loja": "Não foi possível adicionar esta pessoa. Confira o e-mail ou procure a CredMaisPay.",
  usuario: "Não foi possível alterar o acesso desta pessoa.",
  reenvio: "Só é possível reenviar o convite para funcionários ativos que ainda não entraram.",
  sessoes: "Não foi possível encerrar as sessões desta pessoa.",
  nome: "Use um nome de 2 a 80 letras.",
  perfil: "O convite foi enviado, mas não foi possível salvar o perfil ou o nome. Ajuste na lista abaixo.",
};

export default async function StoreTeamPage({ searchParams }: { searchParams: Promise<{ erro?: string; convite?: string; atualizado?: string; visibilidade?: string; sessoes?: string }> }) {
  const { client, storeId, membership, user } = await requireStore();
  // Only the store admin manages the team; staff are sent back to the overview.
  if (membership.role !== "store_admin") redirect("/loja");
  const [{ data: members, error }, { data: emails }, params, { data: storeRow }] = await Promise.all([
    client.from("user_memberships").select("user_id, role, active, created_at, staff_profile, display_name").eq("store_id", storeId).order("created_at", { ascending: true }),
    client.rpc("store_member_access", { p_store_id: storeId }),
    searchParams,
    client.from("stores").select("staff_sees_own_only").eq("id", storeId).maybeSingle(),
  ]);
  const ownOnly = storeRow?.staff_sees_own_only === true;
  const accessById = new Map(((emails ?? []) as { user_id: string; email: string; last_sign_in_at: string | null }[]).map((row) => [row.user_id, row]));
  const message = params.erro ? MESSAGES[params.erro] : undefined;

  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Área da loja</p><h1>Equipe</h1><p>Convide funcionários e controle quem acessa a loja. Responsáveis são definidos pela CredMaisPay.</p></div>
      <div className="inline-actions"><Link className="button-secondary" href="/loja/desempenho"><BarChart3 size={14} /> Desempenho por vendedor</Link></div></div>
    {params.visibilidade && <div className="info-banner" role="status">Permissão de visualização atualizada.</div>}
    {params.convite && <div className="info-banner" role="status">Convite enviado. A pessoa recebe um e-mail para definir a senha.</div>}
    {params.atualizado && <div className="info-banner" role="status">Acesso atualizado.</div>}
    {params.sessoes && <div className="info-banner" role="status">Sessões encerradas. A pessoa precisa entrar de novo.</div>}
    {message && <div className="form-error mb-4" role="alert">{message}</div>}

    <div className="detail-main">
      <section className="panel">
        <div className="panel-header"><div><h2>Pessoas com acesso</h2><p>Funcionários cadastram e acompanham propostas; só o responsável altera dados da loja e a equipe.</p></div><span className="count-pill">{members?.length ?? 0}</span></div>
        {error && <p className="panel-error">Não foi possível carregar a equipe.</p>}
        <ul className="action-list">
          {(members ?? []).map((member) => {
            const self = member.user_id === user.id;
            const access = accessById.get(member.user_id);
            const pending = Boolean(access) && !access?.last_sign_in_at;
            return <li key={member.user_id} className={`action-item ${member.active ? "is-approved" : "is-expired"}`}>
              <div className="min-w-0"><strong>{member.display_name ?? access?.email ?? "Usuário"}{self ? " (você)" : ""}</strong>{member.display_name && access?.email && <small>{access.email}</small>}<small>{member.role === "store_admin" ? "Responsável da loja" : "Funcionário"} · {!member.active ? "acesso desativado" : pending ? "convite pendente (ainda não entrou)" : `último acesso ${formatDateTime(access!.last_sign_in_at!)}`} · desde {formatDateTime(member.created_at)}</small>
                {member.role === "store_staff" && !self && <form action={setStaffProfile} className="mt-1 inline-actions"><input type="hidden" name="user_id" value={member.user_id} />
                  <select name="profile" defaultValue={member.staff_profile ?? "gerente"} aria-label="Perfil de acesso">{Object.entries(STAFF_PROFILES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select>
                  <button className="table-link" type="submit">Salvar perfil</button></form>}
                <details className="mt-1"><summary className="table-link cursor-pointer disclosure-button">{member.display_name ? "Mudar nome" : "Dar um nome"}</summary><form action={setMemberName} className="mt-1 inline-actions"><input type="hidden" name="user_id" value={member.user_id} /><input name="name" defaultValue={member.display_name ?? ""} minLength={2} maxLength={80} placeholder="Nome" aria-label="Nome" required /><button className="table-link" type="submit">Salvar nome</button></form></details>
                {pending && member.active && member.role === "store_staff" && <form action={resendStaffInvite} className="mt-1"><input type="hidden" name="user_id" value={member.user_id} /><button className="table-link" type="submit">Reenviar convite</button></form>}</div>
              {!self && <ActionMenu title={member.display_name ?? access?.email ?? "Pessoa"}><ConfirmAction action={endMemberSessions} hidden={{ user_id: member.user_id }} label="Encerrar sessões" warning="A pessoa sai de todos os aparelhos e precisa entrar de novo. Uma tela já aberta pode continuar por alguns minutos." confirmLabel="Confirmo encerrar as sessões" />
              {member.role === "store_staff" && (member.active
                ? <ConfirmAction action={setStaffActive} hidden={{ user_id: member.user_id, active: "false" }} label={pending ? "Cancelar convite" : "Desativar"} warning={pending ? "Desativa o acesso deste convite. O link de e-mail não concede acesso à loja." : "O acesso desta pessoa é bloqueado na hora."} confirmLabel={pending ? "Confirmo cancelar o convite" : "Confirmo a desativação"} />
                : <form action={setStaffActive}><input type="hidden" name="user_id" value={member.user_id} /><input type="hidden" name="active" value="true" /><button className="button-secondary" type="submit">Reativar</button></form>)}</ActionMenu>}
            </li>;
          })}
        </ul>
      </section>

      <section className="detail-card">
        <div className="form-panel-heading"><span className="form-step"><UserPlus size={15} /></span><div><h2>Convidar funcionário</h2><p>Cada e-mail pode pertencer a uma única loja.</p></div></div>
        <form action={inviteStaffMember} className="decision-form">
          <div className="form-field"><label htmlFor="staff-name">Nome</label><input id="staff-name" name="name" minLength={2} maxLength={80} autoComplete="off" placeholder="Ex.: Maria" /></div>
          <div className="form-field"><label htmlFor="staff-email">E-mail do funcionário</label><input id="staff-email" name="email" type="email" required autoComplete="off" placeholder="pessoa@sualoja.com.br" /></div>
          <div className="form-field"><label htmlFor="staff-profile">O que a pessoa pode fazer</label><select id="staff-profile" name="profile" defaultValue="vendedor">{Object.entries(STAFF_PROFILES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></div>
          <button className="button-primary" type="submit">Enviar convite</button>
        </form>
        <p className="status-explainer">Ao desativar, o acesso é bloqueado na hora. O histórico de propostas da pessoa continua na loja. Perfis: o vendedor não vê repasses nem recebíveis; o caixa não abre novas solicitações. A regra vale no banco de dados.</p>
      </section>

      <section className="detail-card">
        <div className="form-panel-heading"><span className="form-step"><EyeOff size={15} /></span><div><h2>O que os funcionários veem</h2><p>{ownOnly ? "Cada funcionário vê só as solicitações, clientes e vendas que ele mesmo cadastrou." : "Todos os funcionários veem todas as solicitações, clientes e vendas da loja."}</p></div></div>
        <form action={setStaffVisibility} className="decision-form">
          <input type="hidden" name="own_only" value={ownOnly ? "false" : "true"} />
          <button className={ownOnly ? "button-secondary" : "button-primary"} type="submit">{ownOnly ? "Liberar tudo para os funcionários" : "Cada funcionário vê só o que cadastrou"}</button>
        </form>
        <p className="status-explainer">Você, como responsável, sempre vê tudo. A regra vale no banco de dados, não só na tela.</p>
      </section>
    </div>
  </div>;
}
