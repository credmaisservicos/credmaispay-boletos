import { ModalAction } from "@/components/modal-action";
import { queryText } from "@/lib/ui/search-params.mjs";
import { ActionMenu } from "@/components/action-menu";
import { redirect } from "next/navigation";
import Link from "next/link";
import { EyeOff, Send, UserPlus } from "lucide-react";
import { setStaffVisibility } from "@/app/actions/store-tools";
import { saveBranchStaffPermissions } from "@/app/actions/branch-team";
import { endMemberSessions, grantUnitStaff, inviteStaffMember, resendStaffInvite, resetStaffPermissions, revokeUnitStaff, setMemberName, setStaffActive, setStaffPermissions, setStaffProfile, setUnitStaffProfile } from "@/app/actions/team";
import { STAFF_PROFILES, STORE_CAPABILITIES, profileDefault, storeCan, type StaffPermissions } from "@/lib/store/permissions";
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
import { CountUp } from "@/components/operator/count-up";
import { EmptyGuide } from "@/components/store/empty-guide";
import { RetryButton } from "@/components/retry-button";
import { AccessReviewCard } from "@/components/access-review-card";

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
  perfil: "O convite foi enviado, mas não foi possível salvar o perfil ou o nome. Ajuste na lista abaixo.",
  permissoes: "Não foi possível salvar as permissões desta pessoa. Tente novamente.",
  "gestao-local": "Não foi possível salvar as capacidades. Confira se a autorização e o vínculo da pessoa continuam ativos.",
  vinculo: "Não foi possível dar acesso a esta pessoa. Ela precisa ser funcionária ativa de outra unidade em que você é responsável.",
  inativa: "Esta pessoa está com a conta desativada. Reative o acesso dela antes de vincular a esta unidade.",
  unica: "Esta é a única unidade da pessoa. Para bloquear o acesso dela, use Desativar.",
};

export default async function StoreTeamPage({ searchParams }: { searchParams: Promise<{ erro?: string; convite?: string; atualizado?: string; acesso?: string; visibilidade?: string; sessoes?: string; q?: string; filtro?: string; pagina?: string; revisao?: string }> }) {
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
  const matrixRows = (members ?? []).filter((member) => member.role === "store_staff" && member.active && member.user_id !== user.id && !linkedIds.has(member.user_id));
  const href = (nextPage = 1, nextFilter = filter, query = term) => {
    const search = new URLSearchParams();
    if (query) search.set("q", query);
    if (nextFilter !== "todos") search.set("filtro", nextFilter);
    if (nextPage > 1) search.set("pagina", String(nextPage));
    return `/loja/equipe${search.size ? `?${search}` : ""}`;
  };

  return <div className="page-content store-list-page store-team ob-page lm-page">
    <header className="ob-hello om-rise"><div><p>Loja · Pessoas e acessos</p><h1>Equipe</h1><p>Quem trabalha na loja, o perfil de cada pessoa e o que ela pode fazer. Responsáveis são definidos pela CredMaisPay.</p></div>
      {canManageTeam && <div className="ob-acts">{!error && matrixRows.length > 0 && <Link className="ob-btn" href="#matriz">Quadro de permissões</Link>}<Link className="ob-btn" href="#permissoes">Permissões</Link><Link className="ob-btn is-dark" href="#convidar"><span className="ob-btn-icon"><UserPlus size={14} aria-hidden="true" /></span> Convidar funcionário</Link></div>}</header>
    <StoreToast message={params.visibilidade ? "Permissão de visualização atualizada." : params.convite ? "Convite enviado. A pessoa recebe um e-mail para definir a senha; se não aparecer em alguns minutos, peça para olhar o spam." : params.acesso ? ({ concedido: "Acesso concedido nesta unidade. A pessoa entra com o perfil escolhido e continua com as outras unidades.", ja: "Esta pessoa já tem acesso a esta unidade. Nada foi alterado.", removido: "Acesso removido só desta unidade. As outras unidades da pessoa continuam como estavam.", "ja-removido": "Esta pessoa já não tinha acesso a esta unidade." } as Record<string, string>)[params.acesso] ?? null : params.atualizado ? "Acesso atualizado." : params.sessoes ? "Sessões encerradas. A pessoa precisa entrar de novo." : null} />
    <AccessReviewCard client={client} area="store" result={params.revisao} />
    {message && <div className="form-error mb-4" role="alert">{message}</div>}
    {!canManageTeam && <p className="status-explainer" role={managementUnavailable || delegatedTeam.error ? "alert" : "status"}>{canEditOperational ? "Você pode ajustar as capacidades operacionais da equipe desta filial." : managementUnavailable || delegatedTeam.error ? "Não foi possível confirmar a permissão de edição. Tente atualizar." : centralized.data === true ? "A administradora da matriz gerencia a equipe desta unidade." : "Alterações de equipe são feitas pelo administrador principal da unidade ou pela CredMaisPay."} {canManageNetwork && <Link href="/unidades/equipe" className="table-link">Abrir Equipe e acessos da rede</Link>}</p>}

    {!error && <ul className="tm-numbers om-stagger" aria-label="Resumo da equipe">
      <li className="ob-card ob-dark"><span className="ob-label">Pessoas com acesso</span><strong className="ob-big"><CountUp value={(members ?? []).length} /></strong><small>{visibilityUnavailable ? "Visibilidade indisponível" : ownOnly ? "Funcionários veem só os próprios cadastros" : "Funcionários veem todos os cadastros"}</small></li>
      <li className="ob-card"><span className="ob-label">Ativas</span><strong className="ob-big"><CountUp value={(members ?? []).filter(m => m.active).length} /></strong><small>Entram e trabalham hoje</small></li>
      <li className="ob-card"><span className="ob-label">Convites pendentes</span><strong className="ob-big">{accessError ? "—" : <CountUp value={(members ?? []).filter(m => m.active && pendingInvite(m.user_id)).length} />}</strong><small>Ainda não entraram</small></li>
      <li className="ob-card"><span className="ob-label">Inativas</span><strong className="ob-big"><CountUp value={(members ?? []).filter(m => !m.active).length} /></strong><small>Acesso bloqueado</small></li>
    </ul>}

    <div className="tm-layout">
      <section className="ob-card tm-roster om-rise">
        <div className="ob-head" id="pessoas"><div><h2>Pessoas com acesso</h2><p>{error ? "Equipe indisponível" : `${members?.length ?? 0} pessoa(s) · ${(members ?? []).filter(m => m.active).length} ativa(s) · ${(members ?? []).filter(m => !m.active).length} inativa(s) · ${accessError ? "convites indisponíveis" : `${(members ?? []).filter(m => m.active && pendingInvite(m.user_id)).length} convite(s) pendente(s)`}`}</p></div></div>
        {error && <p className="panel-error" role="alert">Não foi possível carregar a equipe. <RetryButton /></p>}
        {linkedError && <p className="panel-error" role="alert">Não foi possível carregar as pessoas com acesso por outra unidade; a lista e os totais estão incompletos. <RetryButton /></p>}
        {accessError && <p className="panel-error" role="alert">E-mails e últimos acessos indisponíveis. Os convites pendentes não puderam ser conferidos. <RetryButton /></p>}
        <form method="get" className="search-form" role="search"><input type="hidden" name="filtro" value={filter} /><label className="store-filter-field" htmlFor="team-search">Nome ou e-mail<input id="team-search" name="q" type="search" defaultValue={term} maxLength={100} placeholder="Buscar pessoa…" /></label><button className="button-secondary" type="submit">Buscar</button>{term && <Link className="button-secondary" href={href(1, filter, "")}>Limpar busca</Link>}</form>
        <nav className="ob-chips lm-roles" aria-label="Situação da equipe">{[["todos", "Todos"], ["ativos", "Ativos"], ["inativos", "Inativos"], ["pendentes", "Convites pendentes"]].map(([key, label]) => <Link key={key} className="ob-chip" aria-current={filter === key ? "true" : undefined} href={href(1, key)}>{label}</Link>)}</nav>
        {!error && !unavailablePending && <p className="store-result-summary">{rows.length ? `${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, rows.length)} de ${rows.length} pessoa(s) neste filtro` : "Nenhuma pessoa neste filtro."}{(term || filter !== "todos") && <> <Link className="button-secondary" href="/loja/equipe">Limpar filtros</Link></>}</p>}
        {!error && (members ?? []).length <= 1 && !term && filter === "todos" && <EmptyGuide title="Monte a equipe da loja" text="Convide quem atende no balcão: cada pessoa entra com o próprio e-mail e só faz o que o perfil permite." guide="convidar-funcionario" steps={[
          { label: "Convide o primeiro funcionário", hint: "Nome, e-mail e o perfil de acesso", href: "#convidar" },
          { label: "Ajuste as permissões de cada pessoa", hint: "Ligue ou desligue ações além do perfil" },
          { label: "Defina o que o funcionário vê", hint: "Todos os cadastros ou só os próprios", href: "#permissoes" },
        ]} />}
        <ul className="action-list store-team-list om-stagger">
          {(!error && !unavailablePending ? rows.slice((page - 1) * pageSize, page * pageSize) : []).map((member) => {
            const self = member.user_id === user.id;
            const isLinked = linkedIds.has(member.user_id);
            const access = accessById.get(member.user_id);
            const pending = pendingInvite(member.user_id);
            const adjustments = (member.staff_permissions ?? {}) as StaffPermissions;
            const adjusted = STORE_CAPABILITIES.filter(({ key }) => typeof adjustments[key] === "boolean").length;
            const staffProfile = member.staff_profile ?? "gerente";
            const label = member.display_name ?? access?.email ?? "Usuário";
            return <li key={member.user_id} className={`action-item tm-person ${member.active ? "is-approved" : "is-expired"}`}>
              <span className={`tm-avatar${member.role === "store_admin" ? " is-admin" : ""}`} aria-hidden>{label.split(/[\s@.]+/).filter(Boolean).slice(0, 2).map((word: string) => word[0]).join("").toUpperCase()}{pending && member.active && <i className="om-breathe" />}</span>
              <div className="min-w-0"><strong>{member.display_name ?? access?.email ?? "Usuário"}{self ? " (você)" : ""}</strong>{!accessError && access && member.role === "store_staff" && <span className={`tm-invite${!member.active ? " is-off" : pending ? " is-wait" : " is-ok"}`}>{!member.active ? (pending ? "Convite cancelado" : "Acesso desativado") : pending ? `Convite enviado em ${formatDateTime(member.created_at)} · aguardando o primeiro acesso` : "Convite aceito"}</span>}{member.display_name && access?.email && <small>{access.email}</small>}<small>{member.role === "store_admin" ? "Responsável da loja" : `Funcionário · ${STAFF_PROFILES[staffProfile as keyof typeof STAFF_PROFILES] ?? STAFF_PROFILES.gerente}${adjusted ? ` · ${adjusted} ajuste(s)` : ""}`} · {member.active ? "Ativo" : "Inativo"}</small>{isLinked && <small>{member.role === "store_staff" ? "Acesso por vínculo de unidade: o perfil vale só nesta unidade e as outras unidades da pessoa não mudam." : "Responsável por vínculo de unidade. Alterações são feitas pela CredMaisPay."}</small>}<small>{!access || accessError ? "Último acesso indisponível" : pending || !access.last_sign_in_at ? "Ainda não entrou" : `Último acesso ${formatDateTime(access.last_sign_in_at!)}`} · desde {formatDateTime(member.created_at)}</small>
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
                {canManageTeam && !isLinked && <ModalAction label={<>Editar nome{member.role === "store_staff" && !self ? " e perfil" : ""}</>} title="Editar pessoa da equipe">
                {member.role === "store_staff" && !self && <form action={setStaffProfile} className="mt-1 inline-actions"><input type="hidden" name="user_id" value={member.user_id} />
                  <label className="store-filter-field" htmlFor={`profile-${member.user_id}`}>Perfil de acesso<select id={`profile-${member.user_id}`} name="profile" defaultValue={member.staff_profile ?? "gerente"}>{Object.entries(STAFF_PROFILES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
                  <PendingSubmit className="button-secondary">Salvar perfil</PendingSubmit></form>}
                <form action={setMemberName} className="mt-1 inline-actions"><input type="hidden" name="user_id" value={member.user_id} /><label className="store-filter-field" htmlFor={`name-${member.user_id}`}>Nome da pessoa<input id={`name-${member.user_id}`} name="name" defaultValue={member.display_name ?? ""} minLength={2} maxLength={80} autoComplete="off" required /></label><PendingSubmit className="button-secondary">Salvar nome</PendingSubmit></form></ModalAction>}
                {canManageTeam && isLinked && member.role === "store_staff" && !self && <ModalAction label="Perfil nesta unidade" title="Perfil de acesso nesta unidade">
                  <form action={setUnitStaffProfile} className="mt-1 inline-actions"><input type="hidden" name="user_id" value={member.user_id} />
                    <label className="store-filter-field" htmlFor={`unit-profile-${member.user_id}`}>Perfil de acesso nesta unidade<select id={`unit-profile-${member.user_id}`} name="profile" defaultValue={member.staff_profile ?? "gerente"}>{Object.entries(STAFF_PROFILES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
                    <PendingSubmit className="button-secondary" pendingLabel="Salvando…">Salvar perfil</PendingSubmit></form>
                  <p className="status-explainer">Muda só o perfil desta unidade. Nas outras unidades a pessoa mantém o perfil que já tem.</p>
                </ModalAction>}
                {canManageTeam && !isLinked && member.role === "store_staff" && !self && <ModalAction label="Permissões" title={`Permissões de ${member.display_name ?? access?.email ?? "funcionário"}`}>
                  <form action={setStaffPermissions} className="decision-form">
                    <input type="hidden" name="user_id" value={member.user_id} />
                    <fieldset className="grid gap-2">
                      <legend className="text-muted">Ponto de partida: {STAFF_PROFILES[staffProfile as keyof typeof STAFF_PROFILES] ?? STAFF_PROFILES.gerente}. Marque o que a pessoa pode fazer.</legend>
                      {STORE_CAPABILITIES.map(({ key, label, hint }) => {
                        const id = `perm-${member.user_id}-${key}`;
                        const isAdjusted = typeof adjustments[key] === "boolean" && adjustments[key] !== profileDefault(staffProfile, key);
                        return <div key={key}><label className="cancel-confirm" htmlFor={id}><input id={id} type="checkbox" name="capability" value={key} aria-describedby={`${id}-hint`} defaultChecked={storeCan({ role: "store_staff", staff_profile: staffProfile, staff_permissions: adjustments }, key)} /> {label}{isAdjusted && <span className="priority-tag">Ajuste</span>}</label><small id={`${id}-hint`} className="text-muted">{hint}</small></div>;
                      })}
                    </fieldset>
                    <PendingSubmit className="button-primary" pendingLabel="Salvando…">Salvar permissões</PendingSubmit>
                  </form>
                  {adjusted > 0 && <form action={resetStaffPermissions} className="mt-1"><input type="hidden" name="user_id" value={member.user_id} /><PendingSubmit className="button-secondary" pendingLabel="Voltando…">Voltar ao padrão do perfil</PendingSubmit></form>}
                </ModalAction>}
                {canManageTeam && pending && member.active && member.role === "store_staff" && <form action={resendStaffInvite} className="mt-1 tm-resend"><input type="hidden" name="user_id" value={member.user_id} /><PendingSubmit className="button-secondary" pendingLabel="Reenviando…"><Send size={14} aria-hidden="true" /> Reenviar convite</PendingSubmit><small>Não chegou? Peça para olhar o spam e a aba Promoções do e-mail.</small></form>}</div>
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

      <aside className="tm-side">
      {canManageTeam ? <>
      <section className="detail-card om-rise" id="convidar">
        <div className="form-panel-heading"><span className="form-step"><UserPlus size={15} /></span><div><h2>Convidar funcionário</h2><p>Use um e-mail que ainda não tem acesso. Quem já trabalha em outra unidade sua aparece em “Dar acesso a quem já é de outra unidade”.</p></div></div>
        <form action={inviteStaffMember} className="decision-form">
          <div className="form-field"><label htmlFor="staff-name">Nome</label><input id="staff-name" name="name" minLength={2} maxLength={80} autoComplete="off" placeholder="Ex.: Maria" /></div>
          <div className="form-field"><label htmlFor="staff-email">E-mail do funcionário</label><input id="staff-email" name="email" type="email" inputMode="email" spellCheck={false} required autoComplete="off" placeholder="pessoa@sualoja.com.br" /></div>
          <div className="form-field"><label htmlFor="staff-profile">O que a pessoa pode fazer</label><select id="staff-profile" name="profile" defaultValue="vendedor">{Object.entries(STAFF_PROFILES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></div>
          <div className="st-sticky-submit"><PendingSubmit className="button-primary" pendingLabel="Enviando convite…">Enviar convite</PendingSubmit></div>
        </form>
        <p className="status-explainer">Ao desativar, o acesso é bloqueado na hora. O histórico de propostas da pessoa continua na loja. Perfis: o vendedor não vê antecipações nem recebíveis; o caixa não abre novas solicitações. Depois do convite, use Permissões em cada pessoa para ligar ou desligar ações. A regra vale no banco de dados.</p>
        <Link className="button-secondary mobile-only" href="#pessoas">Voltar à equipe</Link>
      </section>

      {canManageTeam && (candidates.length > 0 || candidatesError) && <section className="detail-card om-rise" id="vincular">
        <div className="form-panel-heading"><span className="form-step"><UserPlus size={15} /></span><div><h2>Dar acesso a quem já é de outra unidade</h2><p>Só aparecem funcionários das unidades em que você é responsável.</p></div></div>
        {candidatesError ? <p className="panel-error" role="alert">Não foi possível carregar essas pessoas. <RetryButton /></p> : <ConfirmAction action={grantUnitStaff} hidden={{}} label="Dar acesso a uma pessoa" warning="A pessoa passa a entrar nesta unidade, na hora, só com o perfil escolhido. Ela continua com as outras unidades como estão, e você pode remover este acesso quando quiser. Cada mudança fica registrada." confirmLabel="Confirmo dar acesso a esta unidade">
          <div className="form-field"><label htmlFor="grant-user">Pessoa</label><select id="grant-user" name="user_id" required defaultValue=""><option value="" disabled>Escolha uma pessoa</option>{candidates.map((person) => <option key={person.user_id} value={person.user_id}>{person.display_name ?? person.email} · {person.units}</option>)}</select></div>
          <div className="form-field"><label htmlFor="grant-profile">Perfil nesta unidade</label><select id="grant-profile" name="profile" defaultValue="vendedor">{Object.entries(STAFF_PROFILES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></div>
        </ConfirmAction>}
        <p className="status-explainer">O acesso vale só aqui. Para quem você já vinculou, use Perfil nesta unidade e Remover desta unidade na lista.</p>
      </section>}

      <section className="detail-card om-rise" id="permissoes">
        <div className="form-panel-heading"><span className="form-step"><EyeOff size={15} /></span><div><h2>O que os funcionários veem</h2><p>{visibilityUnavailable ? "Não foi possível consultar a configuração atual. Tente novamente antes de alterar." : ownOnly ? "Cada funcionário vê só as solicitações, clientes e vendas que ele mesmo cadastrou." : "Todos os funcionários veem todas as solicitações, clientes e vendas da loja."}</p></div></div>
        {visibilityUnavailable ? <RetryButton /> : <form action={setStaffVisibility} className="decision-form">
          <input type="hidden" name="own_only" value={ownOnly ? "false" : "true"} />
          <PendingSubmit className="button-secondary">{ownOnly ? "Mostrar todos os cadastros" : "Limitar aos próprios cadastros"}</PendingSubmit>
        </form>}
        <p className="status-explainer">Você, como responsável, sempre vê tudo. A regra vale no banco de dados, não só na tela.</p>
        <Link className="ob-chip" href="/loja/tutorial/perfis-de-acesso">Guia: perfis de acesso</Link>
      </section>
      </> : <section className="detail-card"><h2>Equipe em modo de leitura</h2><p>Esta conta tem acesso vinculado à unidade. A administração da equipe fica com o responsável principal ou com a CredMaisPay.</p></section>}
      </aside>
    </div>

    {canManageTeam && !error && matrixRows.length > 0 && <section className="ob-card tm-matrix om-rise" id="matriz" aria-labelledby="tm-matrix-title">
      <div className="ob-head"><div><h2 id="tm-matrix-title">Quadro de permissões</h2><p>Cada linha é um funcionário ativo. Marque o que a pessoa pode fazer e salve a linha. Responsáveis podem tudo e não aparecem aqui.</p></div></div>
      <div className="overflow-x-auto"><table className="tm-matrix-table">
        <caption className="screen-reader-only">Permissões por pessoa. Cada linha tem o próprio botão Salvar.</caption>
        <thead><tr><th scope="col">Pessoa</th>{STORE_CAPABILITIES.map(({ key, label, hint }) => <th key={key} scope="col" title={hint}>{label}</th>)}<th scope="col"><span className="screen-reader-only">Salvar</span></th></tr></thead>
        <tbody>{matrixRows.map((member) => {
          const profile = member.staff_profile ?? "gerente", adjustments = (member.staff_permissions ?? {}) as StaffPermissions;
          const name = member.display_name ?? accessById.get(member.user_id)?.email ?? "Funcionário", formId = `matrix-${member.user_id}`;
          return <tr key={member.user_id}>
            <th scope="row"><strong>{name}</strong><small>{STAFF_PROFILES[profile as keyof typeof STAFF_PROFILES] ?? STAFF_PROFILES.gerente}</small></th>
            {STORE_CAPABILITIES.map(({ key, label }) => { const isAdjusted = typeof adjustments[key] === "boolean" && adjustments[key] !== profileDefault(profile, key); return <td key={key} className={isAdjusted ? "is-adjusted" : undefined}>
              <input form={formId} type="checkbox" name="capability" value={key} aria-label={`${label}: ${name}`} defaultChecked={storeCan({ role: "store_staff", staff_profile: profile, staff_permissions: adjustments }, key)} />{isAdjusted && <span className="screen-reader-only"> (ajuste)</span>}
            </td>; })}
            <td><form id={formId} action={setStaffPermissions}><input type="hidden" name="user_id" value={member.user_id} /><PendingSubmit className="button-secondary" pendingLabel="Salvando…">Salvar</PendingSubmit></form></td>
          </tr>;
        })}</tbody>
      </table></div>
      <p className="status-explainer">Contorno na célula: diferente do padrão do perfil. Algumas ações exigem duas permissões (por exemplo, Clientes também exige Vender). A regra vale no banco de dados.</p>
    </section>}
  </div>;
}
