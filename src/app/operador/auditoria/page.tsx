import Link from "next/link";
import { Download, Search } from "lucide-react";
import { ErrorNote } from "@/components/ui";
import { ListPagination } from "@/components/list-pagination";
import { AUDIT_GROUPS, auditGroupTypes, isAuditGroup } from "@/lib/operator/audit-groups";
import { requireOperator } from "@/lib/operator/context";
import { groupByDay } from "@/lib/operator/system-module";
import { AUDIT_EVENT_LABELS, formatCents, formatDateTime, formatDay, todayInBrazil } from "@/lib/ui/labels";
import { MonthBars } from "@/components/month-bars";
import { RankBars } from "@/components/charts";
import "./auditoria.css";

const PAGE_SIZE = 100;
const DETAIL_LABELS: Record<string, string> = {
  reason: "Motivo", note: "Observação", method: "Forma", paid_on: "Pago em", installment_number: "Parcela",
  payout_cents: "Repasse", expected_cents: "Esperado", received_cents: "Recebido", role: "Perfil", active: "Ativo",
  previous_status: "Status anterior", by: "Por", registered_by: "Registrado por", cancelled_installments: "Parcelas canceladas",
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

export default async function OperatorAuditPage({ searchParams }: { searchParams: Promise<{ loja?: string; tipo?: string; de?: string; ate?: string; pagina?: string; pessoa?: string; grupo?: string }> }) {
  const { client } = await requireOperator();
  const params = await searchParams;
  const storeId = params.loja && /^[0-9a-f-]{36}$/i.test(params.loja) ? params.loja : "";
  const type = params.tipo && AUDIT_EVENT_LABELS[params.tipo] ? params.tipo : "";
  const from = params.de && /^\d{4}-\d{2}-\d{2}$/.test(params.de) ? params.de : "";
  const to = params.ate && /^\d{4}-\d{2}-\d{2}$/.test(params.ate) ? params.ate : "";
  const page = Math.max(1, Math.min(500, Number.parseInt(params.pagina ?? "1", 10) || 1));
  const person = params.pessoa && /^[0-9a-f-]{36}$/i.test(params.pessoa) ? params.pessoa : "";
  const group = !type && isAuditGroup(params.grupo) ? params.grupo : "";

  let query = client.from("audit_events").select("id, store_id, application_id, actor_id, event_type, details, created_at", { count: "exact" });
  if (storeId) query = query.eq("store_id", storeId);
  if (type) query = query.eq("event_type", type);
  if (group) query = query.in("event_type", auditGroupTypes(group));
  if (person) query = query.eq("actor_id", person);
  if (from) query = query.gte("created_at", `${from}T00:00:00-03:00`);
  if (to) query = query.lte("created_at", `${to}T23:59:59.999-03:00`);
  const since = todayInBrazil(-13);
  const [{ data: events, count, error }, { data: stores }, { data: emails }, { data: team }, { data: recent }] = await Promise.all([
    query.order("created_at", { ascending: false }).range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1),
    client.from("stores").select("id, name").order("name", { ascending: true }).limit(1000),
    storeId ? client.rpc("store_member_emails", { p_store_id: storeId }) : Promise.resolve({ data: [] }),
    client.rpc("operator_team"),
    // shortcut: up to 5000 events in the window, enough for the chart; upgrade to a grouped RPC if the volume grows.
    client.from("audit_events").select("event_type, created_at").gte("created_at", `${since}T00:00:00-03:00`).limit(5000),
  ]);
  const dayOf = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(iso));
  const recentRows = (recent ?? []) as { event_type: string; created_at: string }[];
  const days = Array.from({ length: 14 }, (_, index) => todayInBrazil(index - 13));
  const perDay = days.map((day) => ({ key: day, label: `${day.slice(8)}/${day.slice(5, 7)}`, value: recentRows.filter((row) => dayOf(row.created_at) === day).length, display: "" })).map((point) => ({ ...point, display: `${point.value} evento(s)` }));
  const perGroup = AUDIT_GROUPS.map((item) => { const types = auditGroupTypes(item.key); return { key: item.key, label: item.label, href: `/operador/auditoria?grupo=${item.key}`, value: recentRows.filter((row) => types.includes(row.event_type)).length }; }).map((row) => ({ ...row, display: String(row.value) })).sort((a, b) => b.value - a.value);
  const storeName = new Map((stores ?? []).map((store) => [store.id, store.name as string]));
  // Store members (when a store is chosen) and the operator team, so operator actions show an e-mail too.
  const emailById = new Map([...((team ?? []) as { user_id: string; email: string }[]), ...((emails ?? []) as { user_id: string; email: string }[])].map((row) => [row.user_id, row.email]));
  const totalPages = Math.max(1, Math.ceil((count ?? 0) / PAGE_SIZE));
  const filters = { loja: storeId, tipo: type, grupo: group, de: from, ate: to, pessoa: person };
  const filtered = Object.values(filters).some(Boolean);
  const pageHref = (target: number) => {
    const search = new URLSearchParams(Object.entries(filters).filter(([, value]) => value));
    if (target > 1) search.set("pagina", String(target));
    const value = search.toString();
    return value ? `/operador/auditoria?${value}` : "/operador/auditoria";
  };
  const timeline = groupByDay(events ?? [], (event) => event.created_at);

  return <div className="page-content ob-page">
    <header className="ob-hello"><div><p>Sistema</p><h1>Auditoria</h1></div>
      <div className="ob-acts"><a className="ob-btn is-dark" title="Exporta até 10 mil eventos com os filtros da tela" href={`/operador/auditoria/exportar?${new URLSearchParams(Object.entries(filters).filter(([, value]) => value))}`}><span className="ob-btn-icon"><Download size={14} aria-hidden="true" /></span>Exportar CSV{filtered ? " filtrado" : ""}</a></div></header>
    <section className="ob-card" aria-labelledby="aud-events">
      <div className="ob-head"><div><h2 id="aud-events">Linha do tempo</h2><p>{count ?? 0} evento(s) · página {page} de {totalPages}</p></div></div>
      <form method="get" className="ob-work-filters" aria-label="Filtrar eventos">
        <div className="aud-filters">
          <label>Área<select name="grupo" defaultValue={group}><option value="">Todas</option>{AUDIT_GROUPS.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}</select></label>
          <label>Loja<select name="loja" defaultValue={storeId}><option value="">Todas</option>{(stores ?? []).map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}</select></label>
          <button className="button-secondary" type="submit"><Search size={14} aria-hidden="true" /> Filtrar</button>
          {filtered && <Link href="/operador/auditoria" className="button-secondary">Limpar</Link>}
        </div>
        <details open={Boolean(type || from || to || person)}>
          <summary className="disclosure-button">Tipo, período e pessoa</summary>
          <div className="aud-filters">
            <label>Tipo<select name="tipo" defaultValue={type}><option value="">Todos</option>{TYPE_OPTIONS.map(([area, options]) => <optgroup key={area} label={area}>{options.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</optgroup>)}</select></label>
            <label>De<input type="date" name="de" defaultValue={from} /></label>
            <label>Até<input type="date" name="ate" defaultValue={to} /></label>
            <label>Pessoa<select name="pessoa" defaultValue={person}><option value="">Todas</option>{((team ?? []) as { user_id: string; email: string }[]).map((member) => <option key={member.user_id} value={member.user_id}>{member.email} (operador)</option>)}{((emails ?? []) as { user_id: string; email: string }[]).map((member) => <option key={member.user_id} value={member.user_id}>{member.email} (loja)</option>)}</select></label>
          </div>
          <p className="ob-quiet">Selecione uma loja e aplique os filtros para carregar seus usuários. O tipo de evento tem prioridade quando uma área também está selecionada.</p>
        </details>
      </form>
      {error && <ErrorNote retry>Não foi possível carregar a auditoria.</ErrorNote>}
      {!error && (events ?? []).length === 0 && <p className="empty-state">{filtered ? "Nenhum evento com esses filtros. " : "Nenhum evento registrado ainda. As ações do sistema aparecem aqui assim que acontecerem. "}{filtered && <Link className="table-link action-control" href="/operador/auditoria">Limpar filtros</Link>}</p>}
      {timeline.map((day) => <div key={day.day} className="aud-day">
        <h3>{formatDay(day.day)} <span>{day.rows.length} evento(s)</span></h3>
        <ol className="aud-events">{day.rows.map((event) => <li key={event.id}>
          <time dateTime={event.created_at} title={formatDateTime(event.created_at)}>{timeFormat.format(new Date(event.created_at))}</time>
          <div><strong>{AUDIT_EVENT_LABELS[event.event_type] ?? event.event_type}</strong>
            <p>{event.actor_id ? emailById.get(event.actor_id) ?? `Usuário …${String(event.actor_id).slice(-6)}` : "Sistema / banco"}{event.store_id ? ` · ${storeName.get(event.store_id) ?? "Loja"}` : ""}</p>
            {detailText(event.details) && <p className="aud-detail">{detailText(event.details)}</p>}</div>
          {event.application_id && <Link href={`/operador/solicitacoes/${event.application_id}`} className="ob-chip">Solicitação</Link>}
        </li>)}</ol>
      </div>)}
      <ListPagination page={page} count={count ?? 0} pageSize={PAGE_SIZE} href={pageHref} label="Paginação" />
    </section>
    <details className="ob-card ob-fold">
      <summary className="disclosure-button">Atividade dos últimos 14 dias</summary>
      <div className="ob-grid aud-band">
        <section className="ob-card aud-chart"><MonthBars title="Eventos por dia" caption={`${recentRows.length} evento(s) em todas as lojas`} points={perDay} /></section>
        <section className="ob-card"><RankBars title="Por área" empty="Nenhum evento no período." rows={perGroup} /></section>
      </div>
    </details>
  </div>;
}
