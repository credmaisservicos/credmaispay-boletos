import { ModalAction } from "@/components/modal-action";
import { queryText } from "@/lib/ui/search-params.mjs";
import { ActionMenu } from "@/components/action-menu";
import { redirect } from "next/navigation";
import Link from "next/link";
import { Send, UserPlus } from "lucide-react";
import { setStaffVisibility } from "@/app/actions/store-tools";
import { saveBranchStaffPermissions } from "@/app/actions/branch-team";
import { endMemberSessions, grantUnitStaff, inviteStaffMember, resendStaffInvite, revokeUnitStaff, saveStaffAccess, setMemberName, setStaffActive, setUnitStaffProfile } from "@/app/actions/team";
import { STAFF_ABILITIES, STAFF_PROFILE_CARDS, staffAble, storeCan, type StaffPermissions, type StaffProfile } from "@/lib/store/permissions";
import { BRANCH_TEAM_CAPABILITIES } from "@/lib/store/branch-team-permissions";
import { ConfirmAction } from "@/components/confirm-action";
import { StoreToast } from "@/components/store/store-toast";
import { requireStore } from "@/lib/store/context";
import { formatDateTime } from "@/lib/ui/labels";
import { PendingSubmit } from "@/components/pending-submit";
import { ListPagination } from "@/components/list-pagination";
import { storeListPage } from "@/lib/store/list-filters";
import "../loja-mais.css";
import "./equipe.css";
import { EmptyGuide } from "@/components/store/empty-guide";
import { RetryButton } from "@/components/retry-button";
import { AccessReviewCard } from "@/components/access-review-card";
import { ProfileCards, StaffAccessFields } from "./staff-access-fields";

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
  visibilidade: "Não foi possível alterar a visibilidade das solicitações. Tente novamente.",
  funcao: "Escolha a função da pessoa: Vendedor, Caixa ou Gerente.",
  "ja-equipe": "Esta pessoa já está na equipe. Use Editar acesso na lista ou, se ela estiver inativa, Reativar no menu Ações.",
  bloqueado: "Não foi possível salvar as permissões, então o acesso desta pessoa ficou bloqueado. Abra Editar acesso, salve e depois use Reativar no menu Ações.",
  perfil: "O convite foi enviado, mas as permissões não foram salvas e a pessoa pode ter acesso amplo. Abra Editar acesso agora e salve.",
  "nome-convite": "O convite foi enviado, mas não foi possível salvar o nome. Ajuste em Editar acesso.",
  permissoes: "Não foi possível salvar as permissões desta pessoa. Tente novamente.",
  "gestao-local": "Não foi possível salvar as capacidades. Confira se a autorização e o vínculo da pessoa continuam ativos.",
  vinculo: "Não foi possível dar acesso a esta pessoa. Ela precisa ser funcionária ativa de outra unidade em que você é responsável.",
  inativa: "Esta pessoa está com a conta desativada. Reative o acesso dela antes de vincular a esta unidade.",
  unica: "Esta é a única unidade da pessoa. Para bloquear o acesso dela, use Desativar.",
};

export default async function StoreTeamPage({ searchParams }: { searchParams: Promise<{ erro?: string; convite?: string; atualizado?: string; acesso?: string; visibilidade?: string; sessoes?: string; q?: string; filtro?: string; pagina?: string; revisao?: string; convidar?: string }> }) {
  const { client, storeId, membership, user } = await requireStore();
  // Only the store admin manages the team; staff are sent back to the overview.
  if (membership.role !== "store_admin") redirect("/loja");
  const [{ data: memberRows, error }, { data: emails, error: accessError }, params, { data: storeRow, error: visibilityError }, { data: linkedRows, error: linkedError }, { data: candidateRows, error: candidatesError }, { data: scopeRows, error: scopeError }] = await Promise.all([
    client.from("user_memberships").select("user_id, role, active, created_at, staff_profile, staff_permissions, display_name").eq("store_id", storeId).order("created_at", { ascending: true }),
    client.rpc("store_member_access", { p_store_id: storeId }),
    searchParams,
    client.from("stores").select("staff_sees_own_only").eq("id", storeId).maybeSingle(),
    // People who reach this unit through an extra unit link (their first unit is another one): read only, the operator manages them.
    client.rpc("unit_linked_access", { p_store_id: storeId }),
    // People already on the team of another unit this account administers (never a search by e-mail), and how many other units each person has.
    client.rpc("unit_team_candidates", { p_store_id: storeId }),
    client.rpc("unit_staff_scope", { p_store_id: storeId }),
  ]);
  const [{ data: directAdmin, error: directAdminError }, centralized, network, delegatedTeam] = await Promise.all([
    client.from("user_memberships").select("user_id")
      .eq("user_id", user.id).eq("store_id", storeId).eq("role", "store_admin").eq("active", true).maybeSingle(),
    client.rpc("store_team_is_centralized", { p_store_id: storeId }),
    client.rpc("my_store_network"),
    client.rpc("can_edit_delegated_branch_team"),
  ]);
  const managementUnavailable = Boolean(directAdminError || centralized.error);
  const canManageTeam = !managementUnavailable && Boolean(directAdmin) && centralized.data !== true;
  const canEditOperational = !delegatedTeam.error && delegatedTeam.data === true;
  const canManageNetwork = !network.error && Array.isArray(network.data) && network.data.some((unit) => unit.store_id === storeId);
  const candidates = (candidatesError ? [] : candidateRows ?? []) as { user_id: string; email: string; display_name: string | null; units: string }[];
  const otherUnits = new Map<string, number>((scopeError ? [] : scopeRows ?? []).map((row: { user_id: string; other_units: number }) => [row.user_id, row.other_units]));
  const linked: { user_id: string; email: string; role: string; staff_profile: string | null; staff_permissions: StaffPermissions | null; display_name: string | null; active: boolean; linked_at: string; last_sign_in_at: string | null }[] = linkedError ? [] : (linkedRows ?? []);
  const linkedIds = new Set(linked.map((row) => row.user_id));
  const members = [...(memberRows ?? []), ...linked.map((row) => ({ user_id: row.user_id, role: row.role, active: row.active, created_at: row.linked_at, staff_profile: row.staff_profile, staff_permissions: row.staff_permissions, display_name: row.display_name }))];
  const ownOnly = storeRow?.staff_sees_own_only === true;
  const visibilityUnavailable = Boolean(visibilityError || !storeRow);
  const accessById = new Map(((emails ?? []) as { user_id: string; email: string; last_sign_in_at: string | null }[]).concat(linked.map((row) => ({ user_id: row.user_id, email: row.email, last_sign_in_at: row.last_sign_in_at }))).map((row) => [row.user_id, row]));
  const message = params.erro ? MESSAGES[params.erro] : undefined;
  const pendingInvite = (id: string) => !accessError && !linkedIds.has(id) && accessById.has(id) && !accessById.get(id)?.last_sign_in_at;
  const term = queryText(params.q);
  const filter = ["ativos", "inativos", "pendentes"].includes(params.filtro ?? "") ? params.filtro! : "todos";
  const unavailablePending = filter === "pendentes" && Boolean(accessError);
  const rows = (members ?? []).filter(member => (!term || `${member.display_name ?? ""} ${accessById.get(member.user_id)?.email ?? ""}`.toLocaleLowerCase("pt-BR").includes(term.toLocaleLowerCase("pt-BR"))) && (filter === "todos" || (filter === "ativos" && member.active) || (filter === "inativos" && !member.active) || (filter === "pendentes" && member.active && pendingInvite(member.user_id))));
  const pageSize = 20, page = Math.min(storeListPage(params.pagina), Math.max(1, Math.ceil(rows.length / pageSize)));
  const filters = [
    { key: "todos", label: "Todos", count: members.length },
    { key: "ativos", label: "Ativos", count: members.filter((member) => member.active).length },
    { key: "pendentes", label: "Convites pendentes", count: accessError ? null : members.filter((member) => member.active && pendingInvite(member.user_id)).length },
    { key: "inativos", label: "Inativos", count: members.filter((member) => !member.active).length },
  ];
  const href = (nextPage = 1, nextFilter = filter, query = term) => {
    const search = new URLSearchParams();
    if (query) search.set("q", query);
    if (nextFilter !== "todos") search.set("filtro", nextFilter);
    if (nextPage > 1) search.set("pagina", String(nextPage));
    return `/loja/equipe${search.size ? `?${search}` : ""}`;
  };

  return <div className="page-content store-list-page store-team ob-page lm-page">
    <header className="ob-hello om-rise"><div><p>Loja · Pessoas e acessos</p><h1>Equipe</h1><p>Convide quem trabalha na loja e escolha o que cada pessoa pode fazer.</p></div>
      {canManageTeam && <div className="ob-acts"><ModalAction label={<><UserPlus size={16} aria-hidden="true" /> Convidar funcionário</>} title="Convidar funcionário" subtitle="A pessoa recebe um e-mail para criar a senha e entrar." triggerClassName="ob-btn is-dark" wide defaultOpen={params.convidar === "1"}>
        <form action={inviteStaffMember} className="decision-form">
          <div className="tm-pair">
            <div className="form-field"><label htmlFor="staff-name">Nome</label><input id="staff-name" name="name" minLength={2} maxLength={80} autoComplete="off" placeholder="Ex.: Maria" /></div>
            <div className="form-field"><label htmlFor="staff-email">E-mail da pessoa</label><input id="staff-email" name="email" type="email" inputMode="email" spellCheck={false} required autoComplete="off" placeholder="pessoa@sualoja.com.br" /></div>
          </div>
          <StaffAccessFields />
          <PendingSubmit className="button-primary" pendingLabel="Enviando convite…">Enviar convite</PendingSubmit>
        </form>
      </ModalAction></div>}</header>
    <StoreToast message={params.visibilidade ? "Permissão de visualização atualizada." : params.convite ? "Convite enviado. A pessoa recebe um e-mail para definir a senha; se não aparecer em alguns minutos, peça para olhar o spam." : params.acesso ? ({ concedido: "Acesso concedido nesta unidade. A pessoa entra com o perfil escolhido e continua com as outras unidades.", ja: "Esta pessoa já tem acesso a esta unidade. Nada foi alterado.", removido: "Acesso removido só desta unidade. As outras unidades da pessoa continuam como estavam.", "ja-removido": "Esta pessoa já não tinha acesso a esta unidade." } as Record<string, string>)[params.acesso] ?? null : params.atualizado ? "Acesso atualizado." : params.sessoes ? "Sessões encerradas. A pessoa precisa entrar de novo." : null} />
    {message && <div className="form-error mb-4" role="alert">{message}</div>}
    {!canManageTeam && <p className="status-explainer" role={managementUnavailable || delegatedTeam.error ? "alert" : "status"}>{canEditOperational ? "Você pode ajustar as capacidades operacionais da equipe desta filial." : managementUnavailable || delegatedTeam.error ? "Não foi possível confirmar a permissão de edição. Tente atualizar." : centralized.data === true ? "A administradora da matriz gerencia a equipe desta unidade." : "Alterações de equipe são feitas pelo administrador principal da unidade ou pela CredMaisPay."} {canManageNetwork && <Link href="/unidades/equipe" className="table-link">Abrir Equipe e acessos da rede</Link>}</p>}

    <section className="ob-card tm-roster om-rise">
        <div className="ob-head" id="pessoas"><h2>Pessoas com acesso</h2></div>
        {error && <p className="panel-error" role="alert">Não foi possível carregar a equipe. <RetryButton /></p>}
        {linkedError && <p className="panel-error" role="alert">Não foi possível carregar as pessoas com acesso por outra unidade; a lista e os totais estão incompletos. <RetryButton /></p>}
        {accessError && <p className="panel-error" role="alert">E-mails e últimos acessos indisponíveis. Os convites pendentes não puderam ser conferidos. <RetryButton /></p>}
        <form method="get" className="search-form" role="search"><input type="hidden" name="filtro" value={filter} /><label className="store-filter-field" htmlFor="team-search">Nome ou e-mail<input id="team-search" name="q" type="search" defaultValue={term} maxLength={100} placeholder="Buscar pessoa…" /></label><button className="button-secondary" type="submit">Buscar</button>{term && <Link className="button-secondary" href={href(1, filter, "")}>Limpar busca</Link>}</form>
        <nav className="ob-chips lm-roles" aria-label="Situação da equipe">{filters.map(({ key, label, count }) => <Link key={key} className="ob-chip" aria-current={filter === key ? "true" : undefined} href={href(1, key)}>{label}{!error && count !== null && ` (${count})`}</Link>)}</nav>
        {!error && !unavailablePending && (term || filter !== "todos" || rows.length > pageSize) && <p className="store-result-summary">{rows.length ? `${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, rows.length)} de ${rows.length} pessoa(s) neste filtro` : "Nenhuma pessoa neste filtro."}{(term || filter !== "todos") && <> <Link className="button-secondary" href="/loja/equipe">Limpar filtros</Link></>}</p>}
        {!error && (members ?? []).length <= 1 && !term && filter === "todos" && <EmptyGuide title="Monte a equipe da loja" text="Convide quem atende no balcão: cada pessoa entra com o próprio e-mail e só faz o que o perfil permite." guide="convidar-funcionario" steps={[
          { label: "Convide o primeiro funcionário", hint: "Nome, e-mail e a função na loja", href: "/loja/equipe?convidar=1" },
          { label: "Escolha quais cadastros a equipe vê", hint: "Todos da loja ou só os próprios", href: "#permissoes" },
        ]} />}
        <ul className="action-list store-team-list om-stagger">
          {(!error && !unavailablePending ? rows.slice((page - 1) * pageSize, page * pageSize) : []).map((member) => {
            const self = member.user_id === user.id;
            const isLinked = linkedIds.has(member.user_id);
            const access = accessById.get(member.user_id);
            const pending = pendingInvite(member.user_id);
            const adjustments = (member.staff_permissions ?? {}) as StaffPermissions;
            const staffProfile = (member.staff_profile ?? "gerente") as StaffProfile;
            const profileCard = STAFF_PROFILE_CARDS.find(({ key }) => key === staffProfile) ?? STAFF_PROFILE_CARDS[2];
            const abilities = STAFF_ABILITIES.filter((ability) => staffAble({ role: "store_staff", staff_profile: staffProfile, staff_permissions: adjustments }, ability)).length;
            const custom = Object.keys(adjustments).length > 0;
            const label = member.display_name ?? access?.email ?? "Usuário";
            return <li key={member.user_id} className={`action-item tm-person${member.active ? "" : " is-expired"}`}>
              <span className={`tm-avatar${member.role === "store_admin" ? " is-admin" : ""}`} aria-hidden>{label.split(/[\s@.]+/).filter(Boolean).slice(0, 2).map((word: string) => word[0]).join("").toUpperCase()}{pending && member.active && <i className="om-breathe" />}</span>
              <div className="min-w-0"><div className="tm-name"><strong>{label}{self ? " (você)" : ""}</strong><span className="tm-role">{member.role === "store_admin" ? "Responsável" : profileCard.label}</span>{custom && member.role === "store_staff" && <span className="tm-role">Personalizado</span>}{!member.active && <span className="tm-role is-off">{pending ? "Convite cancelado" : "Acesso desativado"}</span>}</div>
                {member.display_name && access?.email && <small>{access.email}</small>}
                <small>{member.role === "store_admin" ? "Pode fazer tudo. Responsáveis são definidos pela CredMaisPay." : custom ? `Pode fazer ${abilities} de ${STAFF_ABILITIES.length} ações principais.` : profileCard.hint}</small>
                {isLinked && <small>{member.role === "store_staff" ? "Também trabalha em outra unidade. O que você muda aqui vale só nesta." : "Responsável por vínculo de unidade. Alterações são feitas pela CredMaisPay."}</small>}
                <small>{!access || accessError ? "Último acesso indisponível" : pending ? (member.active ? `Convite enviado em ${formatDateTime(member.created_at)}. Ainda não entrou.` : "Nunca entrou") : access.last_sign_in_at ? `Último acesso ${formatDateTime(access.last_sign_in_at)}` : "Ainda não entrou"}</small>
                <div className="tm-actions">
                {canEditOperational && member.role === "store_staff" && member.active && !self && <ModalAction label="Capacidades desta filial" title={`Capacidades de ${label}`}>
                  <form action={saveBranchStaffPermissions} className="decision-form">
                    <input type="hidden" name="user_id" value={member.user_id} />
                    <fieldset className="grid gap-2"><legend>Capacidades operacionais nesta filial</legend>
                      {BRANCH_TEAM_CAPABILITIES.map(({ key, label: capability, hint }) => {
                        const id = `local-${member.user_id}-${key}`;
                        return <div key={key}><label className="cancel-confirm" htmlFor={id}><input id={id} type="checkbox" name="capability" value={key}
                          aria-describedby={`${id}-hint`} defaultChecked={storeCan({ role: "store_staff", staff_profile: staffProfile, staff_permissions: adjustments, staff_sees_own_only: ownOnly }, key)} /> {capability}</label>
                          <small id={`${id}-hint`} className="text-muted">{hint}</small></div>;
                      })}
                    </fieldset>
                    <PendingSubmit className="button-primary">Salvar capacidades</PendingSubmit>
                  </form>
                </ModalAction>}
                {canManageTeam && !isLinked && member.role === "store_staff" && !self && <ModalAction label="Editar acesso" title={`Acesso de ${label}`} triggerClassName="button-secondary" wide>
                  <form action={saveStaffAccess} className="decision-form" key={`${member.display_name}:${staffProfile}:${JSON.stringify(adjustments)}`}>
                    <input type="hidden" name="user_id" value={member.user_id} />
                    <div className="form-field"><label htmlFor={`name-${member.user_id}`}>Nome</label><input id={`name-${member.user_id}`} name="name" defaultValue={member.display_name ?? ""} minLength={2} maxLength={80} autoComplete="off" /></div>
                    <StaffAccessFields profile={staffProfile} permissions={adjustments} />
                    <PendingSubmit className="button-primary">Salvar acesso</PendingSubmit>
                  </form>
                </ModalAction>}
                {canManageTeam && !isLinked && (member.role !== "store_staff" || self) && <ModalAction label="Editar nome" title="Editar nome" triggerClassName="button-secondary">
                  <form action={setMemberName} className="decision-form"><input type="hidden" name="user_id" value={member.user_id} /><div className="form-field"><label htmlFor={`name-${member.user_id}`}>Nome</label><input id={`name-${member.user_id}`} name="name" defaultValue={member.display_name ?? ""} minLength={2} maxLength={80} autoComplete="off" required /></div><PendingSubmit className="button-primary">Salvar nome</PendingSubmit></form>
                </ModalAction>}
                {canManageTeam && isLinked && member.role === "store_staff" && !self && <ModalAction label="Editar função" title={`Função de ${label} nesta unidade`} triggerClassName="button-secondary">
                  <form action={setUnitStaffProfile} className="decision-form" key={staffProfile}><input type="hidden" name="user_id" value={member.user_id} />
                    <ProfileCards legend="Qual é a função nesta unidade?" defaultValue={staffProfile} />
                    <p className="status-explainer">Nas outras unidades a pessoa mantém a função que já tem.</p>
                    <PendingSubmit className="button-primary">Salvar função</PendingSubmit></form>
                </ModalAction>}
                {canManageTeam && pending && member.active && member.role === "store_staff" && <form action={resendStaffInvite} className="mt-1 tm-resend"><input type="hidden" name="user_id" value={member.user_id} /><PendingSubmit className="button-secondary" pendingLabel="Reenviando…"><Send size={14} aria-hidden="true" /> Reenviar convite</PendingSubmit><small>Não chegou? Peça para olhar o spam.</small></form>}</div></div>
              {canManageTeam && !self && isLinked && member.role === "store_staff" && <ActionMenu title={member.display_name ?? access?.email ?? "Pessoa"}>
                <ConfirmAction action={revokeUnitStaff} hidden={{ user_id: member.user_id }} label="Remover desta unidade" warning="A pessoa perde o acesso só a esta unidade, na hora. As outras unidades dela continuam como estão e a conta não é desativada. Você pode dar o acesso de novo depois." confirmLabel="Confirmo remover o acesso desta unidade" />
              </ActionMenu>}
              {canManageTeam && !self && !isLinked && <ActionMenu title={member.display_name ?? access?.email ?? "Pessoa"}>
              {member.role === "store_staff" && (otherUnits.get(member.user_id) ?? 0) > 0 && <ConfirmAction action={revokeUnitStaff} hidden={{ user_id: member.user_id }} label="Remover desta unidade" warning="A pessoa perde o acesso só a esta unidade, na hora. A primeira unidade dela passa a ser outra, com o perfil que ela já tem lá, e a conta não é desativada." confirmLabel="Confirmo remover o acesso desta unidade" />}<ConfirmAction action={endMemberSessions} hidden={{ user_id: member.user_id }} label="Encerrar sessões" warning="A pessoa sai de todos os aparelhos e precisa entrar de novo. Uma tela já aberta pode continuar por alguns minutos." confirmLabel="Confirmo encerrar as sessões" />
              {member.role === "store_staff" && (member.active
                ? <ConfirmAction action={setStaffActive} hidden={{ user_id: member.user_id, active: "false" }} label={pending ? "Cancelar convite" : "Desativar"} warning={pending ? "Desativa o acesso deste convite. O link de e-mail não concede acesso à loja." : (otherUnits.get(member.user_id) ?? 0) > 0 ? "Bloqueia a conta inteira na hora: a pessoa perde o acesso também às outras unidades. Para tirar só desta unidade, use Remover desta unidade." : "O acesso desta pessoa é bloqueado na hora."} confirmLabel={pending ? "Confirmo cancelar o convite" : "Confirmo a desativação"} />
                : <form action={setStaffActive}><input type="hidden" name="user_id" value={member.user_id} /><input type="hidden" name="active" value="true" /><PendingSubmit className="button-secondary" pendingLabel="Reativando…">Reativar</PendingSubmit></form>)}</ActionMenu>}
            </li>;
          })}
        </ul>
        {!error && !unavailablePending && <ListPagination page={page} count={rows.length} pageSize={pageSize} href={href} label="Páginas da equipe" />}
      </section>

    <AccessReviewCard client={client} area="store" result={params.revisao} />

    {canManageTeam ? <div className="tm-more">
      <section className="detail-card om-rise" id="permissoes"><h2>Quais cadastros a equipe vê</h2>
        {visibilityUnavailable ? <p className="panel-error" role="alert">Não foi possível consultar a configuração atual. <RetryButton /></p> : <form action={setStaffVisibility} className="decision-form" key={String(ownOnly)}>
          <fieldset className="tm-profiles"><legend className="screen-reader-only">Cadastros visíveis para os funcionários</legend>
            <label className="tm-choice"><input type="radio" name="own_only" value="false" defaultChecked={!ownOnly} /><span><strong>Todos da loja</strong><small>Cada funcionário vê as solicitações, clientes e vendas de todos.</small></span></label>
            <label className="tm-choice"><input type="radio" name="own_only" value="true" defaultChecked={ownOnly} /><span><strong>Só os próprios</strong><small>Cada funcionário vê só o que ele mesmo cadastrou.</small></span></label>
          </fieldset>
          <PendingSubmit className="button-secondary">Salvar</PendingSubmit>
        </form>}
        <p className="status-explainer">Vale para todos os funcionários. Você sempre vê tudo.</p>
        <Link className="ob-chip" href="/loja/tutorial/perfis-de-acesso">Guia: perfis de acesso</Link>
      </section>

      {(candidates.length > 0 || candidatesError) && <section className="detail-card om-rise" id="vincular"><h2>Já trabalha em outra unidade sua?</h2>
        <p className="status-explainer">Dê acesso a esta unidade sem mandar convite novo. O acesso nas outras unidades não muda.</p>
        {candidatesError ? <p className="panel-error" role="alert">Não foi possível carregar essas pessoas. <RetryButton /></p> : <ConfirmAction action={grantUnitStaff} hidden={{}} label="Dar acesso a uma pessoa" warning="A pessoa passa a entrar nesta unidade, na hora, só com a função escolhida. Ela continua com as outras unidades como estão, e você pode remover este acesso quando quiser. Cada mudança fica registrada." confirmLabel="Confirmo dar acesso a esta unidade">
          <div className="form-field"><label htmlFor="grant-user">Pessoa</label><select id="grant-user" name="user_id" required defaultValue=""><option value="" disabled>Escolha uma pessoa</option>{candidates.map((person) => <option key={person.user_id} value={person.user_id}>{person.display_name ?? person.email} · {person.units}</option>)}</select></div>
          <ProfileCards legend="Qual é a função nesta unidade?" defaultValue="vendedor" />
        </ConfirmAction>}
      </section>}
    </div> : <section className="detail-card"><h2>Equipe em modo de leitura</h2><p>Esta conta tem acesso vinculado à unidade. A administração da equipe fica com o responsável principal ou com a CredMaisPay.</p></section>}
  </div>;
}
