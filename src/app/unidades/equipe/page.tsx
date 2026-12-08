import type { Metadata } from "next";
import Link from "next/link";
import { ListToolbar } from "@/components/ui/list-toolbar";
import { redirect } from "next/navigation";
import { endNetworkSessions, inviteNetworkStaff, removeNetworkStaff, resendNetworkStaffInvite, sendNetworkPasswordLink, setNetworkStaffActive, updateNetworkStaff } from "@/app/actions/network-team";
import { changeBranchTeamDelegation } from "@/app/actions/branch-team";
import { ActionMenu } from "@/components/action-menu";
import { ConfirmAction } from "@/components/confirm-action";
import { FinanceHeading } from "@/components/finance-workspace";
import { positivePage } from "@/components/list-pagination";
import { ModalAction } from "@/components/modal-action";
import { PendingSubmit } from "@/components/pending-submit";
import { RetryButton } from "@/components/retry-button";
import { UnitSelectButton } from "@/components/store/unit-select-button";
import { requireRole } from "@/lib/auth/access";
import { isPreviewMode } from "@/lib/preview/client";
import { STAFF_PROFILE_CARDS, STORE_ACTION_CAPABILITIES, storeCan } from "@/lib/store/permissions";
import { formatDateTime } from "@/lib/ui/labels";
import { queryText } from "@/lib/ui/search-params.mjs";
import { GrantFields, type TeamUnitOption } from "./grant-fields";
import { proposalGrantHint } from "./grant-rules";
import { NetworkNavigation } from "../network-overview";
import "@/app/loja/equipe/equipe.css";
import "./network-team.css";

export const metadata: Metadata = { title: "Filiais e funcionários · CredMaisPay" };

type Unit = { store_id: string; name: string; is_head_office: boolean; active: boolean; neighborhood?: string | null; city: string | null; state: string | null };
type Grant = NonNullable<TeamUnitOption["grant"]> & { store_id: string; active: boolean };
type Control = { user_id: string; last_sign_in_at: string | null; blocked_here: boolean; works_outside: boolean };
type Count = { store_id: string; active: number; pending: number; inactive: number };
type TeamManager = { store_id: string; user_id: string; name: string; delegated: boolean };
type Member = {
  user_id: string; email: string | null; display_name: string | null;
  status: keyof typeof states; can_resend: boolean; can_grant: boolean; grants: Grant[];
};

const errors: Record<string, string> = {
  acesso: "O acesso não pôde ser salvo. Confira se a pessoa e as unidades ainda fazem parte da rede.",
  cadastro: "Confira o nome e o e-mail do funcionário.",
  "cadastro-indisponivel": "Não foi possível cadastrar este e-mail na equipe.",
  configuracao: "O serviço de convites está indisponível.",
  envio: "Os acessos foram salvos. O envio do convite falhou e pode ser tentado de novo.",
  leituras: proposalGrantHint,
  permissoes: "Confira o perfil e as permissões escolhidas.",
  reenvio: "Não foi possível reenviar o convite. Confira se continua pendente e aguarde um minuto entre tentativas.",
  "outra-rede": "Esta pessoa também trabalha em uma loja fora da sua rede, então a conta dela não pode ser bloqueada nem desconectada por aqui. Use Remover para tirar o acesso às suas unidades.",
  situacao: "Este bloqueio foi feito pela unidade ou pela CredMaisPay. Fale com a CredMaisPay para reativar esta pessoa.",
  senha: "Não foi possível enviar o link. A pessoa precisa estar ativa e já ter aceitado o convite. Entre um envio e outro, aguarde um minuto.",
  "senha-envio": "O envio do e-mail falhou. Aguarde um minuto e tente de novo.",
  unidades: "Selecione uma ou mais unidades da rede.",
};

const messages: Record<string, string> = {
  acessos: "Acessos atualizados.",
  convite: "Convite enviado.",
  removido: "Acesso removido.",
  inativado: "Pessoa inativada. Ela não entra mais em nenhuma unidade, e as permissões ficaram guardadas.",
  reativado: "Pessoa reativada com a mesma função e as mesmas permissões.",
  senha: "Link enviado para o e-mail da pessoa. É ela quem cria a nova senha.",
  sessoes: "Sessões encerradas. A pessoa precisa entrar de novo.",
};

const states = {
  active: { label: "Ativo", color: "is-good" },
  pending: { label: "Pendente", color: "is-warn" },
  inactive: { label: "Inativo", color: "" },
};

const pageSize = 20;

function unitLabel(unit: Unit) {
  return [unit.is_head_office ? `Matriz · ${unit.name}` : unit.name,
    unit.neighborhood, [unit.city, unit.state].filter(Boolean).join("/")].filter(Boolean).join(" · ");
}

function InviteForm({ units, member, openUnit }: { units: TeamUnitOption[]; member?: Member; openUnit?: string }) {
  return <form action={inviteNetworkStaff} className="decision-form">
    {openUnit && <input type="hidden" name="unidade" value={openUnit} />}
    {member && <input type="hidden" name="user_id" value={member.user_id} />}
    <div className="tm-pair">
      <label className="form-field">Nome do funcionário
        <input name="name" minLength={2} maxLength={80} required defaultValue={member?.display_name ?? ""} />
      </label>
      <label className="form-field">E-mail
        <input name="email" type="email" maxLength={254} required defaultValue={member?.email ?? ""} readOnly={Boolean(member)} />
      </label>
    </div>
    <GrantFields units={units} submitLabel={member ? "Dar acesso" : "Cadastrar e enviar convite"} openUnit={openUnit} />
  </form>;
}

/** Actions on the login itself, the same for staff and for the administrator of a branch. */
function AccountActions({ hidden, name, password, sessions }: { hidden: Record<string, string>; name: string; password: boolean; sessions: boolean }) {
  return <>
    {password && <ConfirmAction action={sendNetworkPasswordLink} hidden={hidden} label="Enviar link de nova senha"
      warning={`${name} recebe um e-mail para criar outra senha. A senha atual vale até a troca, e você não vê a nova.`} confirmLabel="Confirmo o envio do link" />}
    {sessions && <ConfirmAction action={endNetworkSessions} hidden={hidden} label="Encerrar sessões"
      warning={`${name} sai de todos os aparelhos e precisa entrar de novo.`} confirmLabel="Confirmo encerrar as sessões" />}
  </>;
}

function MemberCard({ member, control, units, readOnly, openUnit }: { member: Member; control?: Control; units: Map<string, Unit>; readOnly: boolean; openUnit: string }) {
  const identity = member.display_name ?? member.email ?? "Funcionário";
  const hidden: Record<string, string> = { user_id: member.user_id, ...(openUnit ? { unidade: openUnit } : {}) };
  const linked = new Set(member.status === "inactive" ? [] : member.grants.map(({ store_id }) => store_id));
  const available = [...units.values()].filter((unit) => unit.active && !linked.has(unit.store_id))
    .map((unit) => ({ id: unit.store_id, label: unitLabel(unit) }));
  const grants = member.grants.flatMap((grant) => {
    const unit = units.get(grant.store_id);
    return unit ? [{ id: grant.store_id, label: unitLabel(unit), grant }] : [];
  });
  const editable = grants.filter(({ grant }) => grant.active);
  const status = states[member.status];
  const working = member.status !== "inactive";

  return <li className="units-panel nt-person">
    <div className="nt-who">
      <div className="tm-name"><h3>{identity}</h3><span className={`unit-chip ${status.color}`}>{status.label}</span></div>
      {member.display_name && member.email && <p>{member.email}</p>}
      <p>{member.status === "pending" ? "Convite enviado. Ainda não entrou." : control?.last_sign_in_at ? `Último acesso ${formatDateTime(control.last_sign_in_at)}` : control ? "Ainda não entrou" : "Último acesso indisponível"}</p>
      {!working && control && !control.blocked_here && !member.can_grant && <p>Bloqueado pela unidade ou pela CredMaisPay. Fale com a CredMaisPay para reativar.</p>}
      {control?.works_outside && <p>Também trabalha fora da sua rede.</p>}
    </div>
    <ul className="nt-grants" aria-label={`Unidades de ${identity}`}>
      {grants.map(({ id, label, grant }) => {
        const profile = grant.profile ?? "gerente";
        const access = { role: "store_staff", staff_profile: profile, staff_permissions: grant.permissions, staff_sees_own_only: grant.staff_sees_own_only };
        const permissions = STORE_ACTION_CAPABILITIES.filter(({ key }) => storeCan(access, key));
        return <li key={id}><strong>{label}</strong>
          <details><summary>{STAFF_PROFILE_CARDS.find(({ key }) => key === profile)?.label ?? "Gerente"} · {permissions.length} permissões{grant.active ? "" : " · Unidade inativa"}</summary>
            <p>{permissions.map((item) => item.label).join(" · ") || "Sem permissões nesta unidade."}</p></details>
        </li>;
      })}
    </ul>
    {!readOnly && <div className="nt-actions">
      {working && editable.length > 0 &&
        <ModalAction label="Editar permissões" title="Função e permissões" subtitle={identity} triggerClassName="button-secondary" wide>
          <form action={updateNetworkStaff} className="decision-form">
            {Object.entries(hidden).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
            <GrantFields units={editable} submitLabel="Salvar permissões" openUnit={openUnit} />
          </form>
        </ModalAction>}
      {!working && control?.blocked_here && <form action={setNetworkStaffActive}>
        {Object.entries({ ...hidden, active: "true" }).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
        <PendingSubmit className="button-primary" pendingLabel="Reativando…">Reativar</PendingSubmit>
      </form>}
      {member.can_resend && <form action={resendNetworkStaffInvite}>
        {Object.entries(hidden).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
        <PendingSubmit className="button-secondary" pendingLabel="Reenviando…">Reenviar convite</PendingSubmit>
      </form>}
      {!working && member.can_grant && available.length > 0 && member.email &&
        <ModalAction label="Contratar de novo" title="Dar acesso de novo" subtitle={identity} triggerClassName="button-secondary" wide>
          <InviteForm units={available} member={member} openUnit={openUnit} />
        </ModalAction>}
      {working && <ActionMenu title={identity}>
        {member.can_grant && available.length > 0 && member.email &&
          <ModalAction label="Dar acesso a outra unidade" title="Dar acesso a outra unidade" subtitle={identity} wide>
            <InviteForm units={available} member={member} openUnit={openUnit} />
          </ModalAction>}
        <AccountActions hidden={hidden} name={identity} password={member.status === "active"} sessions={member.status === "active" && control?.works_outside === false} />
        {control?.works_outside === false && <ConfirmAction action={setNetworkStaffActive} hidden={{ ...hidden, active: "false" }} label={member.status === "pending" ? "Suspender convite" : "Inativar"}
          warning={`${identity} deixa de entrar em todas as unidades, na hora. A função e as permissões ficam guardadas, e você pode reativar depois.`} confirmLabel="Confirmo inativar esta pessoa" />}
        {grants.length > 1 && grants.map(({ id, label }) => <ConfirmAction key={id} action={removeNetworkStaff} hidden={{ ...hidden, store_id: id }}
          label={`Remover de ${label}`} warning={`${identity} perde o acesso a ${label}. As outras unidades continuam como estão.`} confirmLabel="Confirmo a remoção desta unidade" />)}
        <ConfirmAction action={removeNetworkStaff} hidden={hidden} label="Remover da equipe"
          warning={`${identity} perde o acesso a: ${grants.map(({ label }) => label).join(", ")}. O histórico de vendas continua na loja. Para bloquear só por um tempo, use Inativar.`} confirmLabel="Confirmo remover esta pessoa da equipe" />
      </ActionMenu>}
    </div>}
  </li>;
}

export default async function NetworkTeamPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { client, membership, unit: session } = await requireRole(["store_admin", "store_staff"]);
  const [params, { data, error: networkError }, preview] = await Promise.all([
    searchParams, client.rpc("my_store_network"), isPreviewMode(),
  ]);
  const network = (data ?? []) as Unit[];
  if (!networkError && !network.some(({ is_head_office }) => is_head_office)) redirect("/acesso-negado");

  const units = new Map(network.map((unit) => [unit.store_id, unit]));
  const active = network.filter((unit) => unit.active).map((unit) => ({ id: unit.store_id, label: unitLabel(unit) }));
  const search = queryText(params.busca, 254);
  const requestedUnit = queryText(params.unidade);
  const requestedStatus = queryText(params.estado);
  const selectedUnit = units.has(requestedUnit) ? requestedUnit : "";
  const selectedStatus = Object.hasOwn(states, requestedStatus) ? requestedStatus : "";
  const page = positivePage(queryText(params.pagina));
  const [{ data: rows, error: teamError }, managers, counts] = networkError ? [{ data: null, error: null }, null, null] : await Promise.all([
    client.rpc("network_staff", { p_search: search || null, p_store_id: selectedUnit || null, p_status: selectedStatus || null, p_offset: (page - 1) * pageSize }),
    preview ? null : client.rpc("network_branch_team_managers", selectedUnit ? { p_store_id: selectedUnit } : {}),
    client.rpc("network_team_counts"),
  ]);
  const team = (rows ?? []) as Member[];
  const controls = team.length ? await client.rpc("network_staff_controls", { p_users: team.map(({ user_id }) => user_id) }) : null;
  const controlBy = new Map(((controls?.data ?? []) as Control[]).map((row) => [row.user_id, row]));
  const countBy = new Map(((counts?.data ?? []) as Count[]).map((row) => [row.store_id, row]));
  const current = units.get(selectedUnit);
  // Same rule as "Solicitar filial" on /unidades: the request starts from the head office.
  const canRequestBranch = !session.needsChoice && membership.role === "store_admin" && network.some((unit) => unit.is_head_office && unit.active && unit.store_id === membership.store_id);
  const localManagers = (managers?.data ?? []) as TeamManager[];
  const resultKey = queryText(params.salvo);
  const errorKey = queryText(params.erro);
  const message = Object.hasOwn(messages, resultKey) ? messages[resultKey] : null;
  const error = Object.hasOwn(errors, errorKey) ? errors[errorKey] : null;
  const failed = Boolean(networkError || teamError);
  const localResult = queryText(params.gestao);
  const href = (next: { unit?: string; status?: string; page?: number; search?: string }) => {
    const filters = new URLSearchParams();
    const values = { busca: next.search ?? search, unidade: next.unit ?? selectedUnit, estado: next.status ?? selectedStatus, pagina: (next.page ?? 1) > 1 ? String(next.page) : "" };
    for (const [key, value] of Object.entries(values)) if (value) filters.set(key, value);
    return filters.size ? `/unidades/equipe?${filters}` : "/unidades/equipe";
  };
  const people = (id: string) => {
    const row = countBy.get(id);
    return row ? `${Number(row.active)} ativo(s)${Number(row.pending) ? ` · ${Number(row.pending)} pendente(s)` : ""}${Number(row.inactive) ? ` · ${Number(row.inactive)} inativo(s)` : ""}` : "Total indisponível";
  };

  return <div className="units-main">
    <FinanceHeading title="Filiais e funcionários" description="Escolha uma unidade para cuidar da equipe, das permissões e dos acessos dela.">
      {!preview && <Link className="button-secondary" href={canRequestBranch ? "/unidades/nova?tipo=filial" : "/unidades#add-title"}>Cadastrar filial</Link>}
      {!preview && active.length > 0 && <ModalAction label="Novo funcionário" title="Novo funcionário" subtitle="A pessoa recebe um e-mail para criar a senha e entrar." triggerClassName="button-primary" wide key={selectedUnit}>
        <InviteForm units={active} openUnit={selectedUnit} />
      </ModalAction>}
    </FinanceHeading>
    {network.some(({ is_head_office }) => is_head_office) && <NetworkNavigation current="equipe" />}
    {message && <p className="info-banner" role="status">{message}</p>}
    {error && <p className="panel-error" role="alert">{error}</p>}
    {failed && <p className="panel-error" role="alert">Não foi possível carregar a equipe. <RetryButton /></p>}
    {!failed && <div className="nt-layout">
      <nav className="nt-units" aria-label="Unidades da rede">
        <Link href={href({ unit: "" })} aria-current={selectedUnit ? undefined : "true"}><strong>Todas as unidades</strong><small>{network.length} unidade(s)</small></Link>
        {network.map((unit) => <Link key={unit.store_id} href={href({ unit: unit.store_id })} aria-current={selectedUnit === unit.store_id ? "true" : undefined}>
          <strong>{unit.is_head_office ? `Matriz · ${unit.name}` : unit.name}</strong>
          <small>{[unit.neighborhood, [unit.city, unit.state].filter(Boolean).join("/")].filter(Boolean).join(" · ")}</small>
          <small>{unit.active ? people(unit.store_id) : "Unidade inativa"}</small>
        </Link>)}
      </nav>

      <div className="nt-main">
        {current && <section className="units-panel nt-unit" aria-label={`Unidade ${current.name}`}>
          <div><h2>{unitLabel(current)}</h2><p>{current.active ? people(current.store_id) : "Unidade inativa. Fale com a CredMaisPay para reativar."}</p></div>
          {current.active && <div className="nt-actions">
            <Link className="button-secondary" href="/unidades/dados">Editar telefone e e-mail</Link>
            <UnitSelectButton unitId={current.store_id} className="button-secondary">Abrir Balcão desta unidade</UnitSelectButton>
          </div>}
        </section>}

        {managers && (managers.error || localManagers.length > 0 || localResult) && <section className="units-panel" id="gestao-local" aria-labelledby="managers-title">
          <h2 id="managers-title">{current ? "Responsável pela filial" : "Responsáveis das filiais"}</h2>
          <p>A filial não tem senha própria: cada pessoa entra com o próprio e-mail. Para trocar a senha de um responsável, envie o link para ele.</p>
          {localResult === "erro" && <p className="panel-error" role="alert">Não foi possível atualizar a autorização. Confira se o responsável ainda tem acesso à filial.</p>}
          {(localResult === "autorizada" || localResult === "retirada") && <p className="info-banner" role="status">{localResult === "autorizada" ? "Gestão local autorizada." : "Autorização retirada."}</p>}
          {managers.error ? <p className="panel-error" role="alert">Não foi possível consultar os responsáveis das filiais. <RetryButton /></p> : <ul className="units-list">
            {localManagers.map((manager) => <li key={`${manager.store_id}:${manager.user_id}`}>
              <div><strong>{manager.name}</strong><p>{units.get(manager.store_id)?.name} · {manager.delegated ? "Pode ajustar a equipe da filial" : "Só consulta a equipe"}</p></div>
              <ActionMenu title={manager.name}>
                <AccountActions hidden={{ user_id: manager.user_id, ...(selectedUnit ? { unidade: selectedUnit } : {}) }} name={manager.name} password sessions />
                <ConfirmAction action={changeBranchTeamDelegation} hidden={{ user_id: manager.user_id, store_id: manager.store_id, enabled: manager.delegated ? "no" : "yes" }}
                  label={manager.delegated ? "Retirar autorização" : "Autorizar a ajustar a equipe"}
                  warning={manager.delegated ? "A pessoa deixa de ajustar as permissões da equipe nesta filial." : "A pessoa poderá ajustar permissões do dia a dia dos funcionários desta filial: fichas, catálogo, estoque, agenda, pós-venda e suporte."}
                  confirmLabel={manager.delegated ? "Confirmo a retirada da autorização" : "Confirmo a autorização para esta filial"} />
              </ActionMenu>
            </li>)}
          </ul>}
        </section>}

        <section aria-labelledby="staff-title" className="nt-main"><h2 id="staff-title">Funcionários</h2>
          <ListToolbar action="/unidades/equipe" label="Buscar funcionário" hidden={{ unidade: selectedUnit, estado: selectedStatus }} tabsLabel="Situação"
            tabs={[["", "Todos"], ["active", "Ativos"], ["pending", "Pendentes"], ["inactive", "Inativos"]].map(([status, label]) => ({ label, href: href({ status }), current: selectedStatus === status }))}
            search={{ name: "busca", value: search, maxLength: 254, placeholder: "Nome ou e-mail" }}
            clearHref={search ? href({ search: "" }) : undefined} />
          {controls?.error && <p className="panel-error" role="alert">Não foi possível conferir a situação das contas. Inativar e encerrar sessões ficam indisponíveis. <RetryButton /></p>}
          {team.length > 0
            ? <ul className="m-0 grid list-none gap-3 p-0">{team.slice(0, pageSize).map((member) =>
              <MemberCard key={`${selectedUnit}:${member.user_id}`} member={member} control={controlBy.get(member.user_id)} units={units} readOnly={preview} openUnit={selectedUnit} />)}</ul>
            : <p className="units-panel">{search || selectedStatus ? "Nenhum funcionário neste filtro." : "Nenhum funcionário nesta unidade. Use Novo funcionário para convidar o primeiro."}</p>}
          {(page > 1 || team.length > pageSize) && <nav className="audit-pager" aria-label="Páginas da equipe">
            <div>{page > 1 && <Link className="button-secondary" href={href({ page: page - 1 })}>Anterior</Link>}</div>
            <span>Página {page}</span>
            <div>{team.length > pageSize && <Link className="button-secondary" href={href({ page: page + 1 })}>Próxima</Link>}</div>
          </nav>}
        </section>
      </div>
    </div>}
  </div>;
}
