import Link from "next/link";
import { AdminAlert, AdminBadge, AdminEmpty, AdminPagination, AdminPanel, AdminScreen } from "@/components/operator/admin-ui";
import type { ReactNode } from "react";
import { loadOperatorStoreOptions } from "@/lib/queries/operator-stores";
import { AUDIT_GROUPS, auditGroupTypes, isAuditGroup } from "@/lib/operator/audit-groups";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { groupByDay } from "@/lib/operator/system-module";
import { AUDIT_EVENT_LABELS, formatCents, formatDateTime, formatDay, todayInBrazil } from "@/lib/ui/labels";
import { AUDIT_FINANCIAL_SCOPES, auditFinancialTypes, auditReferenceFilter, readAuditFinancialScope, readAuditReference } from "./financial-scope";
import "./operator-audit.css";
import { ProtoCard, ProtoHead } from "@/components/op/proto-primitives";

const RedeHead = ({ title, description, eyebrow, actions }: { title: string; description?: ReactNode; eyebrow?: ReactNode; actions?: ReactNode }) => <header className="screen-head"><div className="titles">{eyebrow && <div className="small muted">{eyebrow}</div>}<h1>{title}</h1>{description && <p className="lede">{description}</p>}</div>{actions && <div className="head-actions">{actions}</div>}</header>;

const PAGE_SIZE = 40;
const DETAIL_LABELS: Record<string, string> = {
  reason: "Motivo", note: "Observação", method: "Forma", paid_on: "Pago em", installment_number: "Parcela",
  payout_cents: "Repasse", expected_cents: "Esperado", received_cents: "Recebido", role: "Perfil", active: "Ativo",
  amount_cents: "Valor registrado", previous_amount_cents: "Valor anterior", due_on: "Vencimento", previous_due_on: "Vencimento anterior",
  previous_status: "Status anterior", restored_status: "Status após a revisão", outcome: "Resultado", evidence: "Evidência", resolution: "Tratamento registrado", by: "Por", registered_by: "Registrado por", cancelled_installments: "Parcelas canceladas",
};
const timeFormat = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });

/** Filter options grouped by area (prefix before the dot), labels in Portuguese. */
const TYPE_OPTIONS = Object.entries(Object.entries(AUDIT_EVENT_LABELS).reduce<Record<string, [string, string][]>>((groups, [key, label]) => {
  const area = key.split(".")[0].replace(/_/g, " ");
  (groups[area] ??= []).push([key, label]);
  return groups;
}, {})).sort(([a], [b]) => a.localeCompare(b, "pt-BR")).map(([area, options]) => [area.charAt(0).toUpperCase() + area.slice(1), options.sort((a, b) => a[1].localeCompare(b[1], "pt-BR"))] as const);

function detailText(details: unknown) {
  if (!details || typeof details !== "object") return "";
  return Object.entries(details as Record<string, unknown>)
    // Advance model: one advance per sale, so an installment write-off carries no payout of its own.
    .filter(([key, value]) => DETAIL_LABELS[key] && value !== null && value !== "" && !(key === "payout_cents" && "installment_number" in (details as object)))
    .map(([key, value]) => `${DETAIL_LABELS[key]}: ${key.endsWith("_cents") ? formatCents(Number(value)) : typeof value === "boolean" ? (value ? "sim" : "não") : String(value)}`)
    .join(" · ");
}

export default async function OperatorAuditPage({ searchParams }: { searchParams: Promise<{ loja?: string; tipo?: string; de?: string; ate?: string; pagina?: string; pessoa?: string; grupo?: string; foco?: string; referencia?: string }> }) {
  const { client, membership } = await requireOperator();
  const params = await searchParams;
  const storeId = params.loja && /^[0-9a-f-]{36}$/i.test(params.loja) ? params.loja : "";
  const type = params.tipo && Object.hasOwn(AUDIT_EVENT_LABELS, params.tipo) ? params.tipo : "";
  const from = params.de && /^\d{4}-\d{2}-\d{2}$/.test(params.de) ? params.de : "";
  const to = params.ate && /^\d{4}-\d{2}-\d{2}$/.test(params.ate) ? params.ate : "";
  const page = Math.max(1, Math.min(500, Number.parseInt(params.pagina ?? "1", 10) || 1));
  const person = params.pessoa && /^[0-9a-f-]{36}$/i.test(params.pessoa) ? params.pessoa : "";
  const focus = readAuditFinancialScope(params.foco);
  const reference = readAuditReference(params.referencia);
  const invalidFinancialScope = Boolean((params.foco && !focus) || (params.referencia && !reference));
  const financial = Boolean(focus || params.grupo === "dinheiro" || reference || invalidFinancialScope);
  const group = financial ? "dinheiro" : !type && isAuditGroup(params.grupo) && AUDIT_GROUPS.some((item) => item.key === params.grupo) ? params.grupo : "";

  let query = client.from("audit_events").select("id, store_id, application_id, actor_id, event_type, details, created_at", { count: "exact" });
  if (storeId) query = query.eq("store_id", storeId);
  if (type) query = query.eq("event_type", type);
  const financialTypes = financial ? new Set(auditFinancialTypes(focus)) : null;
  if (financialTypes) query = query.in("event_type", [...financialTypes]);
  else if (group) query = query.in("event_type", auditGroupTypes(group));
  if (reference) query = query.or(auditReferenceFilter(reference));
  if (person) query = query.eq("actor_id", person);
  if (from) query = query.gte("created_at", `${from}T00:00:00-03:00`);
  if (to) query = query.lte("created_at", `${to}T23:59:59.999999-03:00`);
  const since = todayInBrazil(-13);
  const [{ data: events, count, error }, { data: stores, error: storesError }, { data: emails }, { data: team }, { data: recent, count: recentCount, error: recentError }] = await Promise.all([
    invalidFinancialScope ? Promise.resolve({ data: null, count: null, error: { message: "Recorte financeiro inválido." } }) : query.order("created_at", { ascending: false }).order("id").range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1),
    loadOperatorStoreOptions(client),
    storeId ? client.rpc("store_member_emails", { p_store_id: storeId }) : Promise.resolve({ data: [] }),
    client.rpc("operator_team"),
    // Resumo de consulta: mostra os mil registros mais recentes da janela quando houver mais dados.
    client.from("audit_events").select("event_type, created_at", { count: "exact" }).gte("created_at", `${since}T00:00:00-03:00`).order("created_at", { ascending: false }).order("id").limit(1000),
  ]);
  const dayOf = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(iso));
  const recentRows = (recent ?? []) as { event_type: string; created_at: string }[];
  const days = Array.from({ length: 14 }, (_, index) => todayInBrazil(index - 13));
  const perDay = days.map((day) => ({ key: day, label: `${day.slice(8)}/${day.slice(5, 7)}`, value: recentRows.filter((row) => dayOf(row.created_at) === day).length, display: "" })).map((point) => ({ ...point, display: `${point.value} evento(s)` }));
  const perGroup = AUDIT_GROUPS.map((item) => { const types = item.key === "dinheiro" ? auditFinancialTypes(null) : auditGroupTypes(item.key); return { key: item.key, label: item.label, href: `/operador/auditoria?${new URLSearchParams({ grupo: item.key, de: since, ate: todayInBrazil() })}`, value: recentRows.filter((row) => types.includes(row.event_type)).length }; }).map((row) => ({ ...row, display: String(row.value) })).sort((a, b) => b.value - a.value);
  const dayMax = Math.max(1, ...perDay.map((point) => point.value));
  const storeName = new Map((stores ?? []).map((store) => [store.id, store.name as string]));
  // Store members (when a store is chosen) and the operator team, so operator actions show an e-mail too.
  const emailById = new Map([...((team ?? []) as { user_id: string; email: string }[]), ...((emails ?? []) as { user_id: string; email: string }[])].map((row) => [row.user_id, row.email]));
  const totalPages = Math.max(1, Math.ceil((count ?? 0) / PAGE_SIZE));
  const filters = { loja: storeId, tipo: type, grupo: group, de: from, ate: to, pessoa: person, foco: focus ?? "", referencia: reference };
  const filterHref = (overrides: Partial<typeof filters> = {}) => {
    const search = new URLSearchParams(Object.entries({ ...filters, ...overrides }).filter(([, value]) => value));
    return search.size ? `/operador/auditoria?${search}` : "/operador/auditoria";
  };
  const groupHref = (nextGroup: string) => filterHref({ grupo: nextGroup, tipo: "", foco: nextGroup === "dinheiro" ? focus ?? "" : "", referencia: nextGroup === "dinheiro" ? reference : "" });
  const filtered = Boolean(storeId || type || from || to || person || focus || reference || (!financial && group));
  const pageHref = (target: number) => {
    const search = new URLSearchParams(Object.entries(filters).filter(([, value]) => value));
    if (target > 1) search.set("pagina", String(target));
    const value = search.toString();
    return value ? `/operador/auditoria?${value}` : "/operador/auditoria";
  };
  const timeline = groupByDay(events ?? [], (event) => event.created_at);
  const exportHref = `/operador/auditoria/exportar?${new URLSearchParams(Object.entries(filters).filter(([, value]) => value))}`;

  return <AdminScreen><ProtoHead title="Auditoria" lede="Quem fez o quê e quando — incluindo acessos a documentos de clientes. Nada aqui pode ser editado ou apagado." actions={operatorCan(membership.operator_role, "admin") ? <a className="btn" href={exportHref}>Exportar registro</a> : undefined} /><ProtoCard title="Refinar consulta"><form method="get" action="/operador/auditoria" className="audit-filter-form"><input type="hidden" name="grupo" value={group} />{focus && <input type="hidden" name="foco" value={focus} />}<div className="audit-filter-grid"><label>Loja<select name="loja" defaultValue={storeId}><option value="">Todas</option>{(stores ?? []).map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}</select></label><label>Tipo<select name="tipo" defaultValue={type}><option value="">Todos</option>{TYPE_OPTIONS.flatMap(([area, options]) => options.map(([key, label]) => <option key={key} value={key}>{label}</option>))}</select></label><label>De<input type="date" name="de" defaultValue={from} /></label><label>Até<input type="date" name="ate" defaultValue={to} /></label><label>Pessoa<select name="pessoa" defaultValue={person}><option value="">Todas</option>{((team ?? []) as { user_id: string; email: string }[]).map((member) => <option key={member.user_id} value={member.user_id}>{member.email}</option>)}</select></label><label>Referência<input name="referencia" defaultValue={reference ?? ""} maxLength={120} placeholder="ID ou referência" /></label></div><div className="inline-actions"><button className="btn" type="submit">Aplicar filtros</button><Link className="btn" href="/operador/auditoria">Limpar</Link></div></form><nav className="tabs audit-area-tabs" aria-label="Área da auditoria"><Link href={groupHref("")} className={!group ? "tab active" : "tab"}>Todas as áreas</Link>{AUDIT_GROUPS.map((item) => <Link key={item.key} href={groupHref(item.key)} className={group === item.key ? "tab active" : "tab"}>{item.key === "dinheiro" ? "Financeiro" : item.label}</Link>)}</nav></ProtoCard><ProtoCard title="Linha do tempo" subtitle={error || count === null ? "Contagem indisponível" : `${count} evento(s)`}>{error ? <AdminAlert tone="danger">Não foi possível carregar a auditoria.</AdminAlert> : timeline.length === 0 ? <AdminEmpty title="Nenhum evento registrado ainda" /> : <div className="audit-timeline">{timeline.map((day) => <section key={day.day} className="audit-day"><header><h3>{formatDay(day.day)}</h3></header><ol>{day.rows.map((event) => <li key={event.id}><time>{timeFormat.format(new Date(event.created_at))}</time><div className="audit-event-copy"><strong>{AUDIT_EVENT_LABELS[event.event_type] ?? event.event_type}</strong><p>{event.actor_id ? emailById.get(event.actor_id) ?? `Usuário …${String(event.actor_id).slice(-6)}` : "Sistema / banco"}{event.store_id ? ` · ${storeName.get(event.store_id) ?? "Loja"}` : ""}</p>{detailText(event.details) && <small>{detailText(event.details)}</small>}</div></li>)}</ol></section>)}</div>}<AdminPagination page={page} count={count ?? 0} pageSize={PAGE_SIZE} href={pageHref} label="Paginação da auditoria" /></ProtoCard></AdminScreen>;
  /* legacy body retained below for the action/query migration
  return <AdminScreen><div className="rede-screen">
    <RedeHead
      eyebrow={financial ? "Financeiro" : "Sistema"}
      title={financial ? "Histórico de alterações financeiras" : "Auditoria"}
      description={financial ? "Consulte quem registrou cada conferência, correção, baixa ou antecipação." : "Consulte eventos registrados pelo sistema, incluindo decisões, acessos e movimentações financeiras."}
      actions={financial ? <Link className="a2-button is-secondary" href="/operador/financeiro">Voltar ao Financeiro</Link> : undefined}
    />
    {storesError && <AdminAlert tone="warning">Não foi possível carregar as opções de loja.</AdminAlert>}
    <AdminPanel title="Refinar consulta" description="Combine área, período, unidade e pessoa para localizar um registro específico.">
      {financial && <nav className="audit-scope-tabs" aria-label="Escopo financeiro">
        <Link href={filterHref({ foco: "", tipo: "" })} aria-current={!focus ? "page" : undefined}>Todo o financeiro</Link>
        {AUDIT_FINANCIAL_SCOPES.map((item) => <Link key={item.key} href={filterHref({ foco: item.key, tipo: "" })} aria-current={focus === item.key ? "page" : undefined}>{item.label}</Link>)}
      </nav>}
      <form method="get" action="/operador/auditoria" className="audit-filter-form">
        <input type="hidden" name="grupo" value={group} />
        {focus && <input type="hidden" name="foco" value={focus} />}
        <div className="audit-filter-grid">
          <label>Loja<select name="loja" defaultValue={storeId}><option value="">Todas</option>{storeId && !storeName.has(storeId) && <option value={storeId}>Unidade selecionada</option>}{(stores ?? []).map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}</select></label>
          <label>Tipo<select name="tipo" defaultValue={type}><option value="">Todos</option>{type && financialTypes && !financialTypes.has(type) && <option value={type}>{AUDIT_EVENT_LABELS[type]} · fora deste grupo</option>}{TYPE_OPTIONS.map(([area, options]) => {
            const visible = financialTypes ? options.filter(([key]) => financialTypes.has(key)) : options;
            return visible.length > 0 && <optgroup key={area} label={area}>{visible.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</optgroup>;
          })}</select></label>
          <label>De<input type="date" name="de" defaultValue={from} /></label>
          <label>Até<input type="date" name="ate" defaultValue={to} /></label>
          <label>Pessoa<select name="pessoa" defaultValue={person}><option value="">Todas</option>{person && !emailById.has(person) && <option value={person}>Usuário …{person.slice(-6)}</option>}{((team ?? []) as { user_id: string; email: string }[]).map((member) => <option key={member.user_id} value={member.user_id}>{member.email} (operador)</option>)}{((emails ?? []) as { user_id: string; email: string }[]).map((member) => <option key={member.user_id} value={member.user_id}>{member.email} (loja)</option>)}</select></label>
          {financial && <label className="audit-filter-reference">Referência<input name="referencia" defaultValue={reference} maxLength={120} placeholder="ID da conciliação ou antecipação" /></label>}
        </div>
        <div className="audit-filter-footer">
          <p>Selecione uma loja e aplique para carregar seus usuários. O tipo de evento tem prioridade sobre a área.</p>
          <div className="audit-filter-actions"><button className="a2-button" type="submit">Aplicar filtros</button>{filtered && <Link className="a2-button is-secondary" href={financial ? "/operador/auditoria?grupo=dinheiro" : "/operador/auditoria"}>Limpar filtros</Link>}</div>
        </div>
      </form>
      <nav className="tabs audit-area-tabs" aria-label="Área da auditoria">
        <span>Área</span>
        <Link href={groupHref("")} aria-current={!group ? "page" : undefined}>Todas as áreas</Link>
        {AUDIT_GROUPS.map((item) => <Link key={item.key} href={groupHref(item.key)} aria-current={group === item.key ? "page" : undefined}>{item.key === "dinheiro" ? "Financeiro" : item.label}</Link>)}
      </nav>
      {filtered && <div className="audit-active-filters" aria-label="Filtros aplicados">
        {storeId && <Link href={filterHref({ loja: "", pessoa: "" })}>Loja: {storeName.get(storeId) ?? "selecionada"} ×</Link>}
        {type && <Link href={filterHref({ tipo: "" })}>Tipo: {AUDIT_EVENT_LABELS[type] ?? type} ×</Link>}
        {from && <Link href={filterHref({ de: "" })}>Desde {from.split("-").reverse().join("/")} ×</Link>}
        {to && <Link href={filterHref({ ate: "" })}>Até {to.split("-").reverse().join("/")} ×</Link>}
        {person && <Link href={filterHref({ pessoa: "" })}>Pessoa: {emailById.get(person) ?? "selecionada"} ×</Link>}
        {reference && <Link href={filterHref({ referencia: "" })}>Referência: {reference} ×</Link>}
      </div>}
    </AdminPanel>
    <AdminPanel
      title="Linha do tempo"
      description={error || count === null ? "Contagem indisponível" : `${count} evento(s) · página ${page} de ${totalPages}`}
      actions={!error && operatorCan(membership.operator_role, "admin") ? <a className="a2-button is-secondary" href={exportHref}>Exportar CSV{filtered ? " filtrado" : ""}</a> : undefined}
    >
      {!error && operatorCan(membership.operator_role, "admin") && <p className="audit-export-note">{(count ?? 0) > 10_000 ? "O recorte passa de 10 mil eventos. O arquivo traz os 10 mil mais recentes." : "O arquivo usa os filtros selecionados nesta consulta."}</p>}
      {error && <AdminAlert tone="danger">{invalidFinancialScope ? "Recorte financeiro inválido. Revise a referência e os filtros." : "Não foi possível carregar a auditoria. Atualize o recorte antes de exportar."}</AdminAlert>}
      {!error && (events ?? []).length === 0 && <AdminEmpty title={filtered ? "Nenhum evento com esses filtros" : "Nenhum evento registrado ainda"} description={filtered ? "Remova algum filtro para consultar outros registros." : "As ações do sistema aparecerão aqui assim que acontecerem."} action={filtered ? <Link className="a2-button is-secondary" href={financial ? "/operador/auditoria?grupo=dinheiro" : "/operador/auditoria"}>Limpar filtros</Link> : undefined} />}
      {!error && timeline.length > 0 && <div className="card audit-timeline">{timeline.map((day) => <section key={day.day} className="audit-day">
        <header><h3>{formatDay(day.day)}</h3><AdminBadge>{day.rows.length} evento(s)</AdminBadge></header>
        <ol>{day.rows.map((event) => <li key={event.id}>
          <time dateTime={event.created_at} title={formatDateTime(event.created_at)}>{timeFormat.format(new Date(event.created_at))}</time>
          <div className="audit-event-copy"><div className="audit-event-title"><strong>{AUDIT_EVENT_LABELS[event.event_type] ?? event.event_type}</strong>{event.application_id && <AdminBadge tone="info">Solicitação</AdminBadge>}</div>
            <p>{event.actor_id ? emailById.get(event.actor_id) ?? `Usuário …${String(event.actor_id).slice(-6)}` : "Sistema / banco"}{event.store_id ? ` · ${storeName.get(event.store_id) ?? "Loja"}` : ""}</p>
            {detailText(event.details) && <details><summary>Ver detalhes do evento</summary><p className="audit-detail">{detailText(event.details)}</p></details>}
          </div>
          {event.application_id && <Link href={`/operador/solicitacoes/${event.application_id}`} className="a2-button is-secondary audit-event-link">Abrir solicitação</Link>}
        </li>)}</ol>
      </section>)}</div>}
      <AdminPagination page={page} count={count ?? 0} pageSize={PAGE_SIZE} href={pageHref} label="Paginação da auditoria" />
    </AdminPanel>
    <details className="audit-summary-disclosure">
      <summary>Atividade dos últimos 14 dias</summary>
      {recentError ? <AdminAlert tone="warning">O resumo de atividade está indisponível.</AdminAlert> : <div className="audit-summary-grid">
        <AdminPanel title="Eventos por dia" description={`${recentRows.length} evento(s) em todas as lojas`}>
          {recentCount !== null && recentCount > recentRows.length && <p className="audit-summary-note">Resumo parcial dos {recentRows.length} eventos mais recentes, de {recentCount} no período.</p>}
          <div className="audit-bars" aria-label="Eventos por dia">{perDay.map((point) => <div key={point.key} className="audit-bar-column"><span className="audit-bar-value">{point.value}</span><span className="audit-bar-track"><span className="audit-bar-fill" style={{ height: `${point.value ? Math.max(10, point.value / dayMax * 100) : 3}%` }} /></span><small>{point.label}</small></div>)}</div>
        </AdminPanel>
        <AdminPanel title="Por área" description="Distribuição dos eventos no período">
          {perGroup.every((row) => row.value === 0) ? <AdminEmpty title="Nenhum evento no período" /> : <ol className="audit-rank-list">{perGroup.map((row) => <li key={row.key}><Link href={row.href}><span>{row.label}</span><AdminBadge>{row.value}</AdminBadge></Link></li>)}</ol>}
        </AdminPanel>
      </div>}
    </details>
    <p className="audit-footnote">Escolha uma loja para ver o e-mail de quem fez cada ação. Eventos sem autor vêm do banco ou dos processos automáticos (cron, webhook).</p>
  </div></AdminScreen>;
  */
}
