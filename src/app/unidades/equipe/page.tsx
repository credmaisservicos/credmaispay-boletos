import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { inviteNetworkStaff, removeNetworkStaff, resendNetworkStaffInvite, updateNetworkStaff } from "@/app/actions/network-team";
import { changeBranchTeamDelegation } from "@/app/actions/branch-team";
import { ConfirmAction } from "@/components/confirm-action";
import { FinanceHeading } from "@/components/finance-workspace";
import { positivePage } from "@/components/list-pagination";
import { ModalAction } from "@/components/modal-action";
import { PendingSubmit } from "@/components/pending-submit";
import { RetryButton } from "@/components/retry-button";
import { requireRole } from "@/lib/auth/access";
import { isPreviewMode } from "@/lib/preview/client";
import { STAFF_PROFILES, STORE_ACTION_CAPABILITIES, storeCan } from "@/lib/store/permissions";
import { queryText } from "@/lib/ui/search-params.mjs";
import { GrantFields, type TeamUnitOption } from "./grant-fields";
import { proposalGrantHint } from "./grant-rules";
import { NetworkNavigation } from "../network-overview";

export const metadata: Metadata = { title: "Equipe e acessos · CredMaisPay" };

type Unit = { store_id: string; name: string; is_head_office: boolean; active: boolean; neighborhood?: string | null; city: string | null; state: string | null };
type Grant = NonNullable<TeamUnitOption["grant"]> & { store_id: string; active: boolean };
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
  unidades: "Selecione uma ou mais unidades da rede.",
};

const messages: Record<string, string> = {
  acessos: "Acessos atualizados.",
  convite: "Convite enviado.",
  removido: "Acesso removido.",
};

const states = {
  active: { label: "Ativo", color: "is-good" },
  pending: { label: "Pendente", color: "is-warn" },
  inactive: { label: "Desativado", color: "" },
};

const pageSize = 20;
const filterField = "rounded-xl border border-[var(--line)] bg-[var(--surface)] px-3";

function unitLabel(unit: Unit) {
  return [unit.is_head_office ? `Matriz · ${unit.name}` : unit.name,
    unit.neighborhood, [unit.city, unit.state].filter(Boolean).join("/")].filter(Boolean).join(" · ");
}

function InviteForm({ units, member }: { units: TeamUnitOption[]; member?: Member }) {
  return <form action={inviteNetworkStaff} className="decision-form">
    {member && <input type="hidden" name="user_id" value={member.user_id} />}
    <label className="form-field text-sm font-semibold">Nome do funcionário
      <input name="name" minLength={2} maxLength={80} required defaultValue={member?.display_name ?? ""} />
    </label>
    <label className="form-field text-sm font-semibold">E-mail
      <input name="email" type="email" maxLength={254} required defaultValue={member?.email ?? ""} readOnly={Boolean(member)} />
    </label>
    <GrantFields units={units} submitLabel={member ? "Conceder acesso" : "Cadastrar e enviar convite"} />
  </form>;
}

function MemberCard({ member, units, readOnly }: { member: Member; units: Map<string, Unit>; readOnly: boolean }) {
  const identity = member.display_name ?? member.email ?? "Funcionário";
  const linked = new Set(member.status === "inactive" ? [] : member.grants.map(({ store_id }) => store_id));
  const available = [...units.values()].filter((unit) => unit.active && !linked.has(unit.store_id))
    .map((unit) => ({ id: unit.store_id, label: unitLabel(unit) }));
  const grants = member.grants.flatMap((grant) => {
    const unit = units.get(grant.store_id);
    return unit ? [{ id: grant.store_id, label: unitLabel(unit), grant }] : [];
  });
  const editable = grants.filter(({ grant }) => grant.active);
  const status = states[member.status];

  return <li className="units-panel grid min-w-0 gap-3">
    <header className="flex flex-wrap items-start justify-between gap-2">
      <div className="min-w-0 break-words"><h2>{identity}</h2>
        {member.display_name && member.email && <p>{member.email}</p>}
      </div>
      <span className={`unit-chip ${status.color}`}>{status.label}</span>
    </header>
    <ul className="units-list">
      {grants.map(({ id, label, grant }) => {
        const access = { role: "store_staff", staff_profile: grant.profile ?? "gerente",
          staff_permissions: grant.permissions, staff_sees_own_only: grant.staff_sees_own_only } as const;
        const permissions = grant.active && member.status !== "inactive"
          ? STORE_ACTION_CAPABILITIES.filter(({ key }) => storeCan(access, key)) : [];
        const recordScope = storeCan(access, "propostas_unidade") ? "Fichas de toda a unidade" : "Fichas próprias ou atribuídas";
        return <li key={id}>
          <div className="min-w-0"><strong>{label}</strong><p>{STAFF_PROFILES[access.staff_profile]}{grant.active ? "" : " · Unidade inativa"}</p>
            {permissions.length > 0 ? <details className="mt-2">
              <summary className="disclosure-button">{member.status === "pending" ? "Permissões do convite" : "Permissões efetivas"} · {permissions.length}</summary>
              {storeCan(access, "propostas_ler") && <p>{recordScope}</p>}
              <p className="break-words">{permissions.map(({ label }) => label).join(" · ")}</p>
            </details> : <p>Sem permissões ativas nesta unidade.</p>}
          </div>
          {!readOnly && member.status !== "inactive" && <ConfirmAction action={removeNetworkStaff} hidden={{ user_id: member.user_id, store_id: id }}
            label="Remover acesso" warning={`${identity} perde o acesso a ${label} na próxima requisição.`}
            confirmLabel="Confirmo a remoção desta unidade" />}
        </li>;
      })}
    </ul>
    {!readOnly && <div className="inline-actions">
      {editable.length > 0 && member.status !== "inactive" &&
        <ModalAction label="Editar permissões" title="Editar permissões" subtitle={identity} wide>
          <form action={updateNetworkStaff} className="decision-form">
            <input type="hidden" name="user_id" value={member.user_id} />
            <GrantFields units={editable} submitLabel="Salvar permissões" />
          </form>
        </ModalAction>}
      {member.can_grant && available.length > 0 && member.email &&
        <ModalAction label="Conceder acesso" title="Conceder acesso a unidades" subtitle={identity} wide>
          <InviteForm units={available} member={member} />
        </ModalAction>}
      {member.can_resend && <form action={resendNetworkStaffInvite}>
        <input type="hidden" name="user_id" value={member.user_id} />
        <PendingSubmit className="button-secondary" pendingLabel="Reenviando…">Reenviar convite</PendingSubmit>
      </form>}
      {member.status !== "inactive" && <ConfirmAction action={removeNetworkStaff} hidden={{ user_id: member.user_id }}
        label="Remover da rede" warning={`${identity} perde o acesso a estas unidades da rede: ${grants.map(({ label }) => label).join(", ")}.`}
        confirmLabel="Confirmo a remoção de toda a rede" />}
    </div>}
  </li>;
}

export default async function NetworkTeamPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { client } = await requireRole(["store_admin", "store_staff"]);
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
  const [{ data: rows, error: teamError }, managers] = networkError ? [{ data: null, error: null }, null] : await Promise.all([
    client.rpc("network_staff", { p_search: search || null, p_store_id: selectedUnit || null, p_status: selectedStatus || null, p_offset: (page - 1) * pageSize }),
    preview ? null : client.rpc("network_branch_team_managers", selectedUnit ? { p_store_id: selectedUnit } : {}),
  ]);
  const team = (rows ?? []) as Member[];
  const localManagers = (managers?.data ?? []) as TeamManager[];
  const resultKey = queryText(params.salvo);
  const errorKey = queryText(params.erro);
  const message = Object.hasOwn(messages, resultKey) ? messages[resultKey] : null;
  const error = Object.hasOwn(errors, errorKey) ? errors[errorKey] : null;
  const failed = Boolean(networkError || teamError);
  const localResult = queryText(params.gestao);
  const pageHref = (next: number) => {
    const filters = new URLSearchParams();
    if (search) filters.set("busca", search);
    if (selectedUnit) filters.set("unidade", selectedUnit);
    if (selectedStatus) filters.set("estado", selectedStatus);
    if (next > 1) filters.set("pagina", String(next));
    return filters.size ? `/unidades/equipe?${filters}` : "/unidades/equipe";
  };

  return <div className="units-main">
      <FinanceHeading title="Equipe e acessos" description="Gerencie os acessos dos funcionários por unidade.">
        <Link className="button-secondary" href="/unidades">Minhas unidades</Link>
        {!preview && active.length > 0 && <ModalAction label="Novo funcionário" triggerClassName="button-primary" wide>
          <InviteForm units={active} />
        </ModalAction>}
      </FinanceHeading>
      {network.some(({ is_head_office }) => is_head_office) && <NetworkNavigation current="equipe" />}
      {message && <p className="info-banner" role="status">{message}</p>}
      {error && <p className="panel-error" role="alert">{error}</p>}
      {failed && <p className="panel-error" role="alert">Não foi possível carregar a equipe. <RetryButton /></p>}
      {managers && (managers.error || localManagers.length > 0 || localResult) && <details className="units-panel" id="gestao-local" open={localResult ? true : undefined}>
        <summary className="disclosure-button">Gestão local da equipe</summary>
        <p>Autorize um responsável ativo da filial a ajustar as capacidades operacionais dos funcionários daquela unidade.</p>
        {localResult === "erro" && <p className="panel-error" role="alert">Não foi possível atualizar a autorização. Confira se o responsável ainda tem acesso à filial.</p>}
        {(localResult === "autorizada" || localResult === "retirada") && <p className="info-banner" role="status">{localResult === "autorizada" ? "Gestão local autorizada." : "Autorização retirada."}</p>}
        {managers.error ? <p className="panel-error" role="alert">Não foi possível consultar os responsáveis das filiais. <RetryButton /></p> : <ul className="units-list">
          {localManagers.map((manager) => <li key={`${manager.store_id}:${manager.user_id}`}>
            <div><strong>{manager.name}</strong><p>{units.get(manager.store_id)?.name} · {manager.delegated ? "Pode editar capacidades locais" : "Somente consulta"}</p></div>
            <ConfirmAction action={changeBranchTeamDelegation} hidden={{ user_id: manager.user_id, store_id: manager.store_id, enabled: manager.delegated ? "no" : "yes" }}
              label={manager.delegated ? "Retirar autorização" : "Autorizar gestão local"}
              warning={manager.delegated ? "A pessoa deixa de editar as capacidades da equipe nesta filial." : "A pessoa poderá ajustar capacidades operacionais dos funcionários desta filial."}
              confirmLabel={manager.delegated ? "Confirmo a retirada da autorização" : "Confirmo a autorização para esta filial"} />
          </li>)}
        </ul>}
      </details>}
      {!failed && <>
        <form method="get" className="units-panel unit-filter-form" aria-label="Filtrar equipe">
          <label>Buscar<input className={filterField} name="busca" type="search" maxLength={254} placeholder="Nome ou e-mail" defaultValue={search} /></label>
          <label>Unidade<select className={filterField} name="unidade" defaultValue={selectedUnit}><option value="">Todas as unidades</option>
            {network.map((unit) => <option key={unit.store_id} value={unit.store_id}>{unitLabel(unit)}</option>)}
          </select></label>
          <label>Situação<select className={filterField} name="estado" defaultValue={selectedStatus}><option value="">Todas</option>
            {Object.entries(states).map(([value, { label }]) => <option key={value} value={value}>{label}</option>)}
          </select></label>
          <button className="button-secondary" type="submit">Filtrar</button>
        </form>
        {team.length > 0
          ? <ul className="m-0 grid list-none gap-3 p-0">{team.slice(0, pageSize).map((member) =>
            <MemberCard key={member.user_id} member={member} units={units} readOnly={preview} />)}</ul>
          : <p className="units-panel">Nenhum funcionário neste filtro.</p>}
        {(page > 1 || team.length > pageSize) && <nav className="audit-pager" aria-label="Páginas da equipe">
          <div>{page > 1 && <Link className="button-secondary" href={pageHref(page - 1)}>Anterior</Link>}</div>
          <span>Página {page}</span>
          <div>{team.length > pageSize && <Link className="button-secondary" href={pageHref(page + 1)}>Próxima</Link>}</div>
        </nav>}
      </>}
    </div>;
}
