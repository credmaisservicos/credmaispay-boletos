import { loadOperatorStoreOptions } from "@/lib/queries/operator-stores";
import Link from "next/link";
import { ListToolbar } from "@/components/ui/list-toolbar";
import { Download } from "lucide-react";
import { ErrorNote } from "@/components/ui";
import { ListPagination } from "@/components/list-pagination";
import { AUDIT_GROUPS, auditGroupTypes, isAuditGroup } from "@/lib/operator/audit-groups";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { groupByDay } from "@/lib/operator/system-module";
import { AUDIT_EVENT_LABELS, formatCents, formatDateTime, formatDay, todayInBrazil } from "@/lib/ui/labels";
import { MonthBars } from "@/components/month-bars";
import { RankBars } from "@/components/charts";
import { AUDIT_FINANCIAL_SCOPES, auditFinancialTypes, auditReferenceFilter, readAuditFinancialScope, readAuditReference } from "./financial-scope";
import "./auditoria.css";

const PAGE_SIZE = 100;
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
  const storeName = new Map((stores ?? []).map((store) => [store.id, store.name as string]));
  // Store members (when a store is chosen) and the operator team, so operator actions show an e-mail too.
  const emailById = new Map([...((team ?? []) as { user_id: string; email: string }[]), ...((emails ?? []) as { user_id: string; email: string }[])].map((row) => [row.user_id, row.email]));
  const totalPages = Math.max(1, Math.ceil((count ?? 0) / PAGE_SIZE));
  const filters = { loja: storeId, tipo: type, grupo: group, de: from, ate: to, pessoa: person, foco: focus ?? "", referencia: reference };
  const filterHref = (overrides: Partial<typeof filters> = {}) => {
    const search = new URLSearchParams(Object.entries({ ...filters, ...overrides }).filter(([, value]) => value));
    return search.size ? `/operador/auditoria?${search}` : "/operador/auditoria";
  };
  const filtered = Object.values(filters).some(Boolean);
  const pageHref = (target: number) => {
    const search = new URLSearchParams(Object.entries(filters).filter(([, value]) => value));
    if (target > 1) search.set("pagina", String(target));
    const value = search.toString();
    return value ? `/operador/auditoria?${value}` : "/operador/auditoria";
  };
  const timeline = groupByDay(events ?? [], (event) => event.created_at);

  return <div className="page-content ob-page">
    {storesError && <ErrorNote retry>Não foi possível carregar as opções de loja.</ErrorNote>}
    <header className="ob-hello"><div><p>{financial ? "Financeiro" : "Sistema"}</p><h1>{financial ? "Histórico de alterações financeiras" : "Auditoria"}</h1></div>{financial && <Link className="ob-btn" href="/operador/financeiro">Voltar ao Financeiro</Link>}</header>
    <p className="ob-quiet">{financial ? "Consulte quem registrou cada conferência, correção, baixa ou antecipação." : "Consulte eventos registrados pelo sistema, incluindo decisões, acessos e movimentações financeiras."}</p>
    <section className="ob-card" aria-labelledby="aud-events">
      <div className="ob-head"><div><h2 id="aud-events">Linha do tempo</h2><p>{error || count === null ? "Contagem indisponível" : `${count} evento(s) · página ${page} de ${totalPages}`}</p></div></div>
      {financial && <nav className="ob-chips" aria-label="Históricos financeiros"><Link className="ob-chip" href={filterHref({ foco: "", tipo: "" })} aria-current={!focus ? "page" : undefined}>Todo o financeiro</Link>{AUDIT_FINANCIAL_SCOPES.map((item) => <Link key={item.key} className="ob-chip" href={filterHref({ foco: item.key, tipo: "" })} aria-current={focus === item.key ? "page" : undefined}>{item.label}</Link>)}</nav>}
      <ListToolbar action="/operador/auditoria" label="Filtrar eventos" hidden={{ foco: focus ?? "", grupo: group }}
        search={financial ? { name: "referencia", value: reference, maxLength: 120, placeholder: "Referência exata da conciliação ou antecipação" } : undefined}
        filterCount={[storeId, type, from, to, person].filter(Boolean).length}
        filters={<>
          <label>Loja<select name="loja" defaultValue={storeId}><option value="">Todas</option>{storeId && !storeName.has(storeId) && <option value={storeId}>Unidade selecionada</option>}{(stores ?? []).map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}</select></label>
          <label>Tipo<select name="tipo" defaultValue={type}><option value="">Todos</option>{type && financialTypes && !financialTypes.has(type) && <option value={type}>{AUDIT_EVENT_LABELS[type]} · fora deste grupo</option>}{TYPE_OPTIONS.map(([area, options]) => {
              const visible = financialTypes ? options.filter(([key]) => financialTypes.has(key)) : options;
              return visible.length > 0 && <optgroup key={area} label={area}>{visible.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</optgroup>;
            })}</select></label>
          <label>De<input type="date" name="de" defaultValue={from} /></label>
          <label>Até<input type="date" name="ate" defaultValue={to} /></label>
          <label>Pessoa<select name="pessoa" defaultValue={person}><option value="">Todas</option>{person && !emailById.has(person) && <option value={person}>Usuário …{person.slice(-6)}</option>}{((team ?? []) as { user_id: string; email: string }[]).map((member) => <option key={member.user_id} value={member.user_id}>{member.email} (operador)</option>)}{((emails ?? []) as { user_id: string; email: string }[]).map((member) => <option key={member.user_id} value={member.user_id}>{member.email} (loja)</option>)}</select></label>
          <p className="ob-quiet">Selecione uma loja e aplique para carregar seus usuários. O tipo de evento tem prioridade sobre a área.</p>
        </>}
        active={[
          ...(storeId ? [{ label: `Loja: ${storeName.get(storeId) ?? "selecionada"}`, removeHref: filterHref({ loja: "", pessoa: "" }) }] : []),
          ...(type ? [{ label: `Tipo: ${AUDIT_EVENT_LABELS[type] ?? type}`, removeHref: filterHref({ tipo: "" }) }] : []),
          ...(from ? [{ label: `Desde ${from.split("-").reverse().join("/")}`, removeHref: filterHref({ de: "" }) }] : []),
          ...(to ? [{ label: `Até ${to.split("-").reverse().join("/")}`, removeHref: filterHref({ ate: "" }) }] : []),
          ...(person ? [{ label: `Pessoa: ${emailById.get(person) ?? "selecionada"}`, removeHref: filterHref({ pessoa: "" }) }] : []),
          ...(reference ? [{ label: `Referência: ${reference}`, removeHref: filterHref({ referencia: "" }) }] : []),
        ]}
        clearHref={filtered ? (financial ? "/operador/auditoria?grupo=dinheiro" : "/operador/auditoria") : undefined}
        tabs={[{ label: "Todas as áreas", href: filterHref({ grupo: "", tipo: "", referencia: "" }), current: !group }, ...AUDIT_GROUPS.map((item) => ({ label: item.key === "dinheiro" ? "Financeiro" : item.label, href: filterHref({ grupo: item.key, tipo: "", referencia: "" }), current: group === item.key }))]} tabsLabel="Área" />
      {!error && operatorCan(membership.operator_role, "admin") && <div className="ob-acts"><a className="ob-btn is-dark" href={`/operador/auditoria/exportar?${new URLSearchParams(Object.entries(filters).filter(([, value]) => value))}`}><span className="ob-btn-icon"><Download size={14} aria-hidden="true" /></span>Exportar CSV{filtered ? " filtrado" : ""}</a><p className="ob-quiet">{(count ?? 0) > 10_000 ? "O recorte passa de 10 mil eventos. O arquivo traz os 10 mil mais recentes." : "O arquivo usa os filtros selecionados nesta consulta."}</p></div>}
      {error && <ErrorNote retry={!invalidFinancialScope}>{invalidFinancialScope ? "Recorte financeiro inválido. Revise a referência e os filtros." : "Não foi possível carregar a auditoria. Atualize o recorte antes de exportar."}</ErrorNote>}
      {!error && (events ?? []).length === 0 && <p className="empty-state">{filtered ? "Nenhum evento com esses filtros. " : "Nenhum evento registrado ainda. As ações do sistema aparecem aqui assim que acontecerem. "}{filtered && <Link className="table-link action-control" href={financial ? "/operador/auditoria?grupo=dinheiro" : "/operador/auditoria"}>Limpar filtros</Link>}</p>}
      {timeline.map((day) => <div key={day.day} className="aud-day">
        <h3>{formatDay(day.day)} <span>{day.rows.length} evento(s)</span></h3>
        <ol className="aud-events">{day.rows.map((event) => <li key={event.id}>
          <time dateTime={event.created_at} title={formatDateTime(event.created_at)}>{timeFormat.format(new Date(event.created_at))}</time>
          <div><strong>{AUDIT_EVENT_LABELS[event.event_type] ?? event.event_type}</strong>
            <p>{event.actor_id ? emailById.get(event.actor_id) ?? `Usuário …${String(event.actor_id).slice(-6)}` : "Sistema / banco"}{event.store_id ? ` · ${storeName.get(event.store_id) ?? "Loja"}` : ""}</p>
            {detailText(event.details) && <details><summary>Detalhes do evento</summary><p className="aud-detail">{detailText(event.details)}</p></details>}</div>
          {event.application_id && <Link href={`/operador/solicitacoes/${event.application_id}`} className="ob-chip">Solicitação</Link>}
        </li>)}</ol>
      </div>)}
      <ListPagination page={page} count={count ?? 0} pageSize={PAGE_SIZE} href={pageHref} label="Paginação" />
    </section>
    <details className="ob-card ob-fold">
      <summary className="disclosure-button">Atividade dos últimos 14 dias</summary>
      {recentError ? <ErrorNote retry>O resumo de atividade está indisponível.</ErrorNote> : <>
        {recentCount !== null && recentCount > recentRows.length && <p className="ob-quiet">Resumo parcial dos {recentRows.length} eventos mais recentes, de {recentCount} no período.</p>}
        <div className="ob-grid aud-band">
          <section className="ob-card aud-chart"><MonthBars title="Eventos por dia" caption={`${recentRows.length} evento(s) em todas as lojas`} points={perDay} /></section>
          <section className="ob-card"><RankBars title="Por área" empty="Nenhum evento no período." rows={perGroup} /></section>
        </div>
      </>}
    </details>
    <p className="ob-quiet">Escolha uma loja para ver o e-mail de quem fez cada ação. Eventos sem autor vêm do banco ou dos processos automáticos (cron, webhook).</p>
  </div>;
}
