import Link from "next/link";
import { ErrorNote } from "@/components/ui";
import { EmptyGuide } from "@/components/store/empty-guide";
import { ListPagination } from "@/components/list-pagination";
import { PullRefresh } from "@/components/store/pull-refresh";
import { requireStore } from "@/lib/store/context";
import { storeFilterDay, storeListPage } from "@/lib/store/list-filters";
import { selectByIds } from "@/lib/queries/batch";
import { AUDIT_EVENT_LABELS } from "@/lib/ui/labels";
import "./historico.css";

const PAGE = 50;
const SUBJECTS: Record<string, { label: string; prefixes: string[] }> = {
  pedidos: { label: "Solicitações", prefixes: ["application", "document", "pre_application"] },
  vendas: { label: "Vendas e contratos", prefixes: ["sale", "contract", "agreement", "delivery"] },
  dinheiro: { label: "Pagamentos e repasses", prefixes: ["installment", "payout", "fee", "entry", "payment"] },
  loja: { label: "Loja e equipe", prefixes: ["store", "staff", "member", "sessions"] },
};
type Params = { pagina?: string; assunto?: string; de?: string; ate?: string; pessoa?: string };
export default async function StoreHistoryPage({ searchParams }: { searchParams: Promise<Params> }) {
  const { client, storeId, membership } = await requireStore();
  const params = await searchParams, subject = Object.hasOwn(SUBJECTS, params.assunto ?? "") ? params.assunto! : "";
  const from = storeFilterDay(params.de), to = storeFilterDay(params.ate), invalid = Boolean(from && to && from > to);
  const until = to ? new Date(new Date(`${to}T00:00:00-03:00`).getTime() + 86_400_000).toISOString() : "";
  // Filter by person: store admin only (only the admin can list who is on the team); the id must be a member of this store.
  const { data: members } = membership.role === "store_admin" ? await client.rpc("store_member_emails", { p_store_id: storeId }) : { data: [] };
  const people = ((members ?? []) as { user_id: string; email: string }[]);
  const person = people.some(row => row.user_id === params.pessoa) ? params.pessoa! : "";
  let page = storeListPage(params.pagina);
  const load = (at: number) => {
    let query = client.from("audit_events").select("id, application_id, actor_id, event_type, created_at", { count: "exact" }).eq("store_id", storeId).neq("event_type", "document.accessed");
    if (subject) query = query.or(SUBJECTS[subject].prefixes.map(prefix => `event_type.like.${prefix}.*`).join(","));
    if (person) query = query.eq("actor_id", person);
    if (from) query = query.gte("created_at", `${from}T00:00:00-03:00`);
    if (until) query = query.lt("created_at", until);
    return query.order("created_at", { ascending: false }).order("id", { ascending: false }).range((at - 1) * PAGE, at * PAGE - 1);
  };
  let list = invalid ? { data: [], error: null, count: 0 } : await load(page);
  if (!invalid && page > 1 && (list.error?.code === "PGRST103" || (!list.error && page > Math.max(1, Math.ceil((list.count ?? 0) / PAGE))))) { page = list.error ? 1 : Math.max(1, Math.ceil((list.count ?? 0) / PAGE)); list = await load(page); }
  const { data: apps, error: appsError } = await selectByIds<{ id: string; protocol: string }>(client, "applications", "id, protocol", (list.data ?? []).flatMap(row => row.application_id ? [row.application_id] : []), "id", { store_id: storeId });
  // Same rule as the other store pages: only the store admin can list member e-mails.
  const emailOf = new Map(people.map(row => [row.user_id, row.email]));
  const protocol = new Map(apps.map(row => [row.id, row.protocol]));
  const href = (next: number) => `/loja/historico?${new URLSearchParams({ assunto: subject, de: from, ate: to, ...(person ? { pessoa: person } : {}), pagina: String(next) })}`;
  const subjectHref = (key: string) => `/loja/historico?${new URLSearchParams({ ...(key ? { assunto: key } : {}), ...(from ? { de: from } : {}), ...(to ? { ate: to } : {}), ...(person ? { pessoa: person } : {}) })}`;
  const time = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });
  const dayOf = (iso: string) => new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", weekday: "long", day: "2-digit", month: "long" }).format(new Date(iso));
  type Ev = { id: string; application_id: string | null; actor_id: string | null; event_type: string; created_at: string };
  const days = ((list.data ?? []) as Ev[]).reduce<{ day: string; items: Ev[] }[]>((groups, event) => {
    const day = dayOf(event.created_at), last = groups[groups.length - 1];
    if (last?.day === day) last.items.push(event); else groups.push({ day, items: [event] });
    return groups;
  }, []);
  return <div className="page-content store-list-page store-complete store-activity ob-page hs-page">
    <header className="ob-hello om-rise"><div><p>Loja · Auditoria</p><h1>Registro de atividades</h1><p>Tudo o que aconteceu na loja, dia a dia, no horário de Brasília. A abertura de documentos não aparece aqui.</p></div><div className="ob-acts"><Link className="ob-btn" href="/loja/suporte?novo=1#novo">Pedir ajuda</Link></div></header>
    <PullRefresh />
    <section className="ob-card hs-filters om-rise">
      <nav className="ob-chips" aria-label="Assuntos"><Link className="ob-chip" href={subjectHref("")} aria-current={subject ? undefined : "true"}>Todos</Link>{Object.entries(SUBJECTS).map(([key, item]) => <Link key={key} className="ob-chip" href={subjectHref(key)} aria-current={subject === key ? "true" : undefined}>{item.label}</Link>)}</nav>
      <form method="get" className="hs-form">{subject && <input type="hidden" name="assunto" value={subject} />}{people.length > 1 && <label className="store-filter-field">Pessoa<select name="pessoa" defaultValue={person}><option value="">Todas as pessoas</option>{people.map(row => <option key={row.user_id} value={row.user_id}>{row.email}</option>)}</select></label>}<label className="store-filter-field">De<input type="date" name="de" defaultValue={from} /></label><label className="store-filter-field">Até<input type="date" name="ate" defaultValue={to} /></label><button className="ob-btn" type="submit">{people.length > 1 ? "Aplicar filtros" : "Aplicar datas"}</button>{(subject || from || to || person) && <Link className="ob-chip" href="/loja/historico">Limpar filtros</Link>}</form>
      {!invalid && !list.error && <p className="store-result-summary" role="status">{list.count ?? 0} evento(s) neste filtro · mais recentes primeiro.</p>}
    </section>
    {invalid && <p className="form-error" role="alert">A data inicial está depois da final. Corrija o intervalo para consultar o histórico.</p>}
    {appsError && <ErrorNote retry>Alguns protocolos não puderam ser consultados. Os eventos continuam disponíveis.</ErrorNote>}
    {list.error ? <ErrorNote retry>Não foi possível carregar o histórico.</ErrorNote> : !invalid && <>
      {!days.length && <section className="ob-card">{subject || from || to || person
        ? <EmptyGuide title="Nenhum evento neste filtro" text="Mude o assunto ou as datas, ou volte para todo o histórico." guide="registro-de-atividades"><Link className="ob-btn is-dark" href="/loja/historico">Limpar filtros</Link></EmptyGuide>
        : <EmptyGuide title="O histórico começa com a primeira ação" text="Solicitações, vendas, pagamentos e mudanças na equipe aparecem aqui, agrupados por dia, conforme acontecem." guide="registro-de-atividades" />}</section>}
      <div className="hs-days om-stagger">
      {days.map(group => <section key={group.day} className="ob-card hs-day"><div className="ob-head hs-day-head"><h2>{group.day}</h2><span className="ob-quiet">{group.items.length} evento(s)</span></div>
        <ol className="timeline complete-timeline hs-events">{group.items.map(event => <li key={event.id}><strong>{AUDIT_EVENT_LABELS[event.event_type] ?? event.event_type}</strong><time dateTime={event.created_at}>{time.format(new Date(event.created_at))}</time>{event.actor_id && emailOf.get(event.actor_id) && <small>Por {emailOf.get(event.actor_id)}</small>}{event.application_id && (protocol.has(event.application_id) ? <Link className="row-subtle-link" href={`/loja/solicitacoes/${event.application_id}`}>Abrir {protocol.get(event.application_id)}</Link> : <small>Protocolo indisponível</small>)}</li>)}</ol></section>)}
      </div>
      <ListPagination page={page} count={list.count ?? 0} pageSize={PAGE} href={href} label="Páginas de atividade" />
    </>}
  </div>;
}
