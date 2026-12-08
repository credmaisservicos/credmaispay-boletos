import type { Metadata } from "next";
import Link from "next/link";
import { AutoSubmitSelect } from "@/components/ui/auto-submit-select";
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
import { formatDateTime, todayInBrazil } from "@/lib/ui/labels";
import { queryText } from "@/lib/ui/search-params.mjs";
import { GrantFields, type TeamUnitOption } from "./grant-fields";
import { proposalGrantHint } from "./grant-rules";
import { NetworkNavigation } from "../network-overview";
import "@/app/loja/equipe/equipe.css";
import { StoreActivity, StoreNumbers, StorePending, type MonthRow, type Pending } from "./store-panel";
import "./network-team.css";

export const metadata: Metadata = { title: "Administração das lojas · CredMaisPay" };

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
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const tabs = { resumo: "Resumo", funcionarios: "Funcionários", atividades: "Atividades" };

/** Stores of a network usually share the name, so the neighborhood comes first. */
function unitLabel(unit: Unit) {
  return [unit.is_head_office ? "Matriz" : "Filial", unit.neighborhood || [unit.city, unit.state].filter(Boolean).join("/"), unit.name].filter(Boolean).join(" · ");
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
  // With a store chosen, the card shows and edits only that store; the others are just named.
  const shown = openUnit ? grants.filter(({ id }) => id === openUnit) : grants;
  const elsewhere = openUnit ? grants.filter(({ id }) => id !== openUnit) : [];
  const editable = shown.filter(({ grant }) => grant.active);
  const status = states[member.status];
  const working = member.status !== "inactive";

  return <li className="units-panel nt-person">
    <div className="nt-who">
      <div className="tm-name"><h3>{identity}</h3><span className={`unit-chip ${status.color}`}>{status.label}</span></div>
      {member.display_name && member.email && <p>{member.email}</p>}
      <p>{member.status === "pending" ? "Convite enviado. Ainda não entrou." : control?.last_sign_in_at ? `Último acesso ${formatDateTime(control.last_sign_in_at)}` : control ? "Ainda não entrou" : "Último acesso indisponível"}</p>
      {!working && control && !control.blocked_here && !member.can_grant && <p>Bloqueado pela unidade ou pela CredMaisPay. Fale com a CredMaisPay para reativar.</p>}
      {elsewhere.length > 0 && <p>Também trabalha em: {elsewhere.map(({ label }) => label).join(", ")}.</p>}
      {control?.works_outside && <p>Também trabalha fora da sua rede.</p>}
    </div>
    <ul className="nt-grants" aria-label={openUnit ? `Função de ${identity} nesta loja` : `Lojas de ${identity}`}>
      {shown.map(({ id, label, grant }) => {
        const profile = grant.profile ?? "gerente";
        const access = { role: "store_staff", staff_profile: profile, staff_permissions: grant.permissions, staff_sees_own_only: grant.staff_sees_own_only };
        const permissions = STORE_ACTION_CAPABILITIES.filter(({ key }) => storeCan(access, key));
        const role = STAFF_PROFILE_CARDS.find(({ key }) => key === profile)?.label ?? "Gerente";
        return <li key={id}><strong>{openUnit ? role : label}</strong>
          <details><summary>{openUnit ? "" : `${role} · `}{permissions.length} permissões{grant.active ? "" : " · Loja inativa"}</summary>
            <p>{permissions.map((item) => item.label).join(" · ") || "Sem permissões nesta loja."}</p></details>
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
          <ModalAction label="Dar acesso a outra loja" title="Dar acesso a outra loja" subtitle={identity} wide>
            <InviteForm units={available} member={member} openUnit={openUnit} />
          </ModalAction>}
        {openUnit && member.status === "active" && <Link className="button-secondary" href={`/unidades/equipe?unidade=${openUnit}&aba=atividades&pessoa=${member.user_id}`}>Ver o que a pessoa fez</Link>}
        <AccountActions hidden={hidden} name={identity} password={member.status === "active"} sessions={member.status === "active" && control?.works_outside === false} />
        {control?.works_outside === false && <ConfirmAction action={setNetworkStaffActive} hidden={{ ...hidden, active: "false" }} label={member.status === "pending" ? "Suspender convite" : "Inativar"}
          warning={`${identity} deixa de entrar em todas as lojas, na hora. A função e as permissões ficam guardadas, e você pode reativar depois.`} confirmLabel="Confirmo inativar esta pessoa" />}
        {grants.length > 1 && shown.map(({ id, label }) => <ConfirmAction key={id} action={removeNetworkStaff} hidden={{ ...hidden, store_id: id }}
          label={openUnit ? "Remover desta loja" : `Remover de ${label}`} warning={`${identity} perde o acesso a ${label}. As outras lojas continuam como estão.`} confirmLabel="Confirmo a remoção desta loja" />)}
        <ConfirmAction action={removeNetworkStaff} hidden={hidden} label={grants.length > 1 ? "Remover de todas as lojas" : "Remover da equipe"}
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
  const search = queryText(params.busca, 254);
  const requestedUnit = queryText(params.unidade);
  const requestedStatus = queryText(params.estado);
  const selectedUnit = units.has(requestedUnit) ? requestedUnit : "";
  const selectedStatus = Object.hasOwn(states, requestedStatus) ? requestedStatus : "";
  const page = positivePage(queryText(params.pagina));
  // Without a store, people are listed only for a search: the overview keeps each store in its own card.
  const localResult = queryText(params.gestao);
  const requestedTab = queryText(params.aba);
  // A result of a staff action always shows the staff tab it came from.
  const tab = (Object.hasOwn(tabs, requestedTab) ? requestedTab : localResult || search || selectedStatus ? "funcionarios" : "resumo") as keyof typeof tabs;
  const listing = selectedUnit ? tab === "funcionarios" : Boolean(search || selectedStatus);
  const today = todayInBrazil();
  const [{ data: rows, error: teamError }, managers, counts, month, stuck] = networkError ? [{ data: null, error: null }, null, null, null, null] : await Promise.all([
    !listing && !(selectedUnit && tab === "atividades" && queryText(params.pessoa)) ? { data: [], error: null } : client.rpc("network_staff", { p_search: search || null, p_store_id: selectedUnit || null, p_status: selectedStatus || null, p_offset: listing ? (page - 1) * pageSize : 0 }),
    preview ? null : client.rpc("network_branch_team_managers", selectedUnit ? { p_store_id: selectedUnit } : {}),
    client.rpc("network_team_counts"),
    selectedUnit && tab !== "resumo" ? null : client.rpc("owner_units_summary", { p_from: `${today.slice(0, 8)}01`, p_to: today }),
    selectedUnit && tab !== "resumo" ? null : client.rpc("store_network_pending", selectedUnit && units.get(selectedUnit)?.active ? { p_store: selectedUnit } : {}),
  ]);
  const monthBy = new Map(((month?.data ?? []) as MonthRow[]).map((row) => [row.store_id, row]));
  const pending = stuck && !stuck.error ? stuck.data as Pending | null : null;
  const pendingOf = (id: string) => pending ? pending.counts.filter((row) => row.store_id === id).reduce((sum, row) => sum + Number(row.count), 0) : null;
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
  const href = (next: { status?: string; page?: number; search?: string }) => {
    const filters = new URLSearchParams();
    const values = { busca: next.search ?? search, unidade: selectedUnit, aba: selectedUnit ? "funcionarios" : "", estado: next.status ?? selectedStatus, pagina: (next.page ?? 1) > 1 ? String(next.page) : "" };
    for (const [key, value] of Object.entries(values)) if (value) filters.set(key, value);
    return filters.size ? `/unidades/equipe?${filters}` : "/unidades/equipe";
  };
  // The database limits the activity to this store whatever the id; the name is only a label.
  const personId = tab === "atividades" && UUID.test(queryText(params.pessoa)) ? queryText(params.pessoa) : "";
  const person = personId ? team.find(({ user_id }) => user_id === personId) : undefined;
  const activityHref = (next: { page?: number; person?: string }) => {
    const who = next.person ?? personId;
    return `/unidades/equipe?unidade=${selectedUnit}&aba=atividades${who ? `&pessoa=${who}` : ""}${(next.page ?? 1) > 1 ? `&pagina=${next.page}` : ""}`;
  };
  const people = (id: string) => {
    const row = countBy.get(id);
    return row ? `${Number(row.active)} funcionário(s) ativo(s)${Number(row.pending) ? ` · ${Number(row.pending)} pendente(s)` : ""}${Number(row.inactive) ? ` · ${Number(row.inactive)} inativo(s)` : ""}` : "Total indisponível";
  };

  return <div className="units-main">
    <FinanceHeading title="Administração das lojas" description="Escolha a loja para acompanhar as vendas, resolver pendências e cuidar da equipe dela.">
      {!preview && <Link className="button-secondary" href={canRequestBranch ? "/unidades/nova?tipo=filial" : "/unidades#add-title"}>Cadastrar filial</Link>}
    </FinanceHeading>
    {network.some(({ is_head_office }) => is_head_office) && <NetworkNavigation current="equipe" />}
    {message && <p className="info-banner" role="status">{message}</p>}
    {error && <p className="panel-error" role="alert">{error}</p>}
    {failed && <p className="panel-error" role="alert">Não foi possível carregar a equipe. <RetryButton /></p>}
    {!failed && <div className="nt-main">
      <form action="/unidades/equipe" className="nt-picker">
        <label>Qual loja você quer ver?
          <AutoSubmitSelect key={selectedUnit} name="unidade" defaultValue={selectedUnit}>
            <option value="">Todas as lojas ({network.length})</option>
            {network.map((unit) => <option key={unit.store_id} value={unit.store_id}>{unitLabel(unit)}{unit.active ? "" : " (inativa)"}</option>)}
          </AutoSubmitSelect></label>
        <noscript><button className="button-secondary" type="submit">Ver loja</button></noscript>
      </form>

      {current && <section className="units-panel nt-unit" aria-labelledby="unit-title">
        <div><span className="unit-chip">{current.is_head_office ? "Matriz" : "Filial"}</span><h2 id="unit-title">{current.neighborhood || current.name}</h2>
          <p>{[current.name, [current.city, current.state].filter(Boolean).join("/")].filter(Boolean).join(" · ")}</p>
          <p>{current.active ? people(current.store_id) : "Loja inativa. Fale com a CredMaisPay para reativar."}</p></div>
        {current.active && <div className="nt-actions">
          <Link className="button-secondary" href="/unidades/dados">Editar telefone e e-mail</Link>
          <UnitSelectButton unitId={current.store_id} className="button-secondary">Abrir Balcão desta loja</UnitSelectButton>
        </div>}
        <nav className="lt-tabs nt-tabs" aria-label={`Partes da loja ${current.neighborhood || current.name}`}>{Object.entries(tabs).map(([key, label]) =>
          <Link key={key} className={`lt-tab${tab === key ? " is-on" : ""}`} aria-current={tab === key ? "page" : undefined} href={`/unidades/equipe?unidade=${selectedUnit}&aba=${key}`}>{label}</Link>)}</nav>
      </section>}

      {current?.active && tab === "resumo" && <>
        <StoreNumbers month={monthBy.get(selectedUnit)} pending={pendingOf(selectedUnit)} />
        <div className="nt-columns">
          <StorePending pending={pending} failed={Boolean(stuck?.error)} storeId={selectedUnit} />
          <StoreActivity client={client} storeId={selectedUnit} page={1} limit={6} href={activityHref} />
        </div>
      </>}
      {current?.active && tab === "atividades" && <StoreActivity client={client} storeId={selectedUnit} page={page} href={activityHref}
        person={personId ? { id: personId, name: person?.display_name ?? person?.email ?? "a pessoa escolhida" } : null} />}

      {current && tab === "funcionarios" && managers && (managers.error || localManagers.length > 0 || localResult) && <section className="units-panel" id="gestao-local" aria-labelledby="managers-title">
        <h2 id="managers-title">Responsável pela loja</h2>
        <p>A loja não tem senha própria: cada pessoa entra com o próprio e-mail. Para trocar a senha de um responsável, envie o link para ele.</p>
        {localResult === "erro" && <p className="panel-error" role="alert">Não foi possível atualizar a autorização. Confira se o responsável ainda tem acesso à filial.</p>}
        {(localResult === "autorizada" || localResult === "retirada") && <p className="info-banner" role="status">{localResult === "autorizada" ? "Gestão local autorizada." : "Autorização retirada."}</p>}
        {managers.error ? <p className="panel-error" role="alert">Não foi possível consultar os responsáveis das filiais. <RetryButton /></p> : <ul className="units-list">
          {localManagers.map((manager) => <li key={`${manager.store_id}:${manager.user_id}`}>
            <div><strong>{manager.name}</strong><p>{manager.delegated ? "Pode ajustar a equipe desta loja" : "Só consulta a equipe"}</p></div>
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

      {!current && <ListToolbar action="/unidades/equipe" label="Procurar funcionário em todas as lojas"
        search={{ name: "busca", value: search, maxLength: 254, placeholder: "Procurar uma pessoa em todas as lojas" }}
        clearHref={listing ? "/unidades/equipe" : undefined} />}
      {!current && !listing && (month?.error || stuck?.error) && <p className="panel-error" role="alert">Parte dos números não pôde ser carregada. <RetryButton /></p>}
      {!current && !listing && <ul className="nt-cards" aria-label="Lojas da rede">{network.map((unit) => {
        const responsible = localManagers.filter(({ store_id }) => store_id === unit.store_id).map(({ name }) => name);
        return <li key={unit.store_id} className="units-panel">
          <span className="unit-chip">{unit.is_head_office ? "Matriz" : "Filial"}</span>
          <h2>{unit.neighborhood || unit.name}</h2>
          <p>{[unit.name, [unit.city, unit.state].filter(Boolean).join("/")].filter(Boolean).join(" · ")}</p>
          <p>{unit.active ? people(unit.store_id) : "Loja inativa"}</p>
          {unit.active && <StoreNumbers month={monthBy.get(unit.store_id)} pending={pendingOf(unit.store_id)} />}
          {responsible.length > 0 && <p>Responsável: {responsible.join(", ")}</p>}
          <div className="nt-actions"><Link className="button-primary" href={`/unidades/equipe?unidade=${unit.store_id}`} aria-label={`Administrar ${unitLabel(unit)}`}>Administrar esta loja</Link>
            <Link className="button-secondary" href={`/unidades/equipe?unidade=${unit.store_id}&aba=funcionarios`} aria-label={`Funcionários de ${unitLabel(unit)}`}>Funcionários</Link></div>
        </li>;
      })}</ul>}

      {listing && <section aria-labelledby="staff-title" className="nt-main">
        <div className="nt-staff-head"><h2 id="staff-title">{current ? "Funcionários desta loja" : "Pessoas encontradas em todas as lojas"}</h2>
          {!preview && current?.active && <ModalAction label="Novo funcionário" title="Novo funcionário" subtitle={unitLabel(current)} triggerClassName="button-primary" wide key={selectedUnit}>
            <InviteForm units={[{ id: current.store_id, label: unitLabel(current) }]} openUnit={selectedUnit} />
          </ModalAction>}</div>
        {current && <ListToolbar action="/unidades/equipe" label="Buscar funcionário desta loja" hidden={{ unidade: selectedUnit, estado: selectedStatus }} tabsLabel="Situação"
          tabs={[["", "Todos"], ["active", "Ativos"], ["pending", "Pendentes"], ["inactive", "Inativos"]].map(([status, label]) => ({ label, href: href({ status }), current: selectedStatus === status }))}
          search={{ name: "busca", value: search, maxLength: 254, placeholder: "Nome ou e-mail" }}
          clearHref={search ? href({ search: "" }) : undefined} />}
        {controls?.error && <p className="panel-error" role="alert">Não foi possível conferir a situação das contas. Inativar e encerrar sessões ficam indisponíveis. <RetryButton /></p>}
        {team.length > 0
          ? <ul className="m-0 grid list-none gap-3 p-0">{team.slice(0, pageSize).map((member) =>
            <MemberCard key={`${selectedUnit}:${member.user_id}`} member={member} control={controlBy.get(member.user_id)} units={units} readOnly={preview} openUnit={selectedUnit} />)}</ul>
          : <p className="units-panel">{search || selectedStatus ? "Nenhum funcionário neste filtro." : "Nenhum funcionário nesta loja. Use Novo funcionário para convidar o primeiro."}</p>}
        {(page > 1 || team.length > pageSize) && <nav className="audit-pager" aria-label="Páginas da equipe">
          <div>{page > 1 && <Link className="button-secondary" href={href({ page: page - 1 })}>Anterior</Link>}</div>
          <span>Página {page}</span>
          <div>{team.length > pageSize && <Link className="button-secondary" href={href({ page: page + 1 })}>Próxima</Link>}</div>
        </nav>}
      </section>}
    </div>}
  </div>;
}
